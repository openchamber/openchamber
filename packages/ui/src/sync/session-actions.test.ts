import { describe, expect, test, beforeEach, afterEach, mock } from "bun:test"
import { execFileSync } from "node:child_process"
import fsPromises from "node:fs/promises"
import os from "node:os"
import nodePath from "node:path"
import { checkRevertRestorePaths } from "../../../web/server/lib/fs/reverted-folders"
import type { PermissionRequest } from "@/types/permission"
import type { WorktreeMetadata } from "@/types/worktree"
import type { MessagePage } from "@/lib/opencode/client"
import type { FormRequest } from "@/lib/opencode/model"
import type { InputState } from "./input-store"

const transportErrors = await import("@/lib/relay/transport-error")

// Records the client calls the actions make. The actions talk to
// `opencodeClient` only: OpenCode's own SDK never reaches this layer.
const replyCalls: Array<{ method: string; params: Record<string, unknown> }> = []
const registeredSessionDirectories: Array<{ sessionID: string; directory: string }> = []
let formReplyError: unknown | null = null
let selectionApplyError: unknown | null = null
let selectionApplyGate: (() => Promise<void>) | null = null
let formReplyGate: (() => void) | null = null
let agentUnavailableForSelection = false
let formCancelError: unknown | null = null
let formCancelGate: Promise<void> | null = null
let permissionReplyError: unknown | null = null
let permissionReplyGate: Promise<void> | null = null
const sessionMessageRecords = new Map<string, Array<{ info: Message; parts: Part[] }>>()
// The single-message read; null answers not-found.
let sessionMessageRead: ((sessionID: string, messageID: string) => { info: Message; parts: Part[] } | Promise<{ info: Message; parts: Part[] }>) | null = null
// Optional cursor pages for getSessionMessages: the request's cursor selects
// the page by index, so a paged lookup can be pinned without the flat records.
let cursorMessagePages: Array<MessagePage | Error> | null = null
// Runs once a page is read and before it is returned, so the server can change while the reply is held.
let afterMessagePageRead: (() => void) | null = null
const sessionRecords = new Map<string, Session>()
// Records the server returns for a session no sync store holds, so a test can
// shape the cache-miss read without the lookup chain finding the record.
const fetchedSessionRecords = new Map<string, Session>()
const failingRevertSessionIds = new Set<string>()
// Stages that reach the server and then reject, as when the response is lost.
const lostStageResponseSessionIds = new Set<string>()
let sessionReadErrorOnce: Error | null = null
let conversationOnlyRewindSupport: boolean | "legacy" | 404 | undefined = true
let stageRevertGate: Promise<void> | null = null
const stageRevertGates = new Map<string, Promise<void>>()
const restorePaths = new Map<string, string[]>()
let restoreWorkspaceFiles: ((sessionId: string) => Promise<void>) | undefined
let messageReadGate: Promise<void> | null = null
let refreshGate: Promise<void> | null = null
let refreshStarted = false
let sessionReadGate: Promise<void> | null = null
let gatedSessionReadStarted = false
let commitRevertError: Error | null = null
let commitRevertCalls = 0
let commitRevertGate: Promise<void> | null = null
let sessionDeleteError: unknown | null = null
let sessionForkResult: Session | null = null
let sessionForkError: Error | null = null
let beforeSessionForkResolve: (() => void) | null = null
const selectedSessions: Array<{ sessionId: string | null; directoryHint?: string | null }> = []
let beforeSessionDeleteResolve: ((sessionId: string) => void) | null = null
const sessionDeleteGates = new Map<string, Promise<void>>()
let afterGlobalRemove: (() => void) | null = null
// Lets a test switch runtime while a session read is in flight.
let beforeSessionGetResolve: (() => void) | null = null
const sessionMoveErrorsById = new Map<string, Error>()
let globalHasLoaded = true
const deletedChatDirectories: string[] = []
const globalUpsertedSessions: unknown[] = []
let sessionMoveBeforeResponse: ((sessionId: string, directory: string) => void) | null = null
const globalUpsertedSessionBatches: Session[][] = []
const globalRemovedSessionIds: string[] = []
// Sessions this client is holding. `archiveSessions` reads them to decide which
// sessions can be archived by the server in one batch.
let globalActiveSessions: Session[] = []
const openchamberRouteRequests: Array<{ path: string; body: Record<string, unknown> }> = []
// Lets a test switch runtime while the archive/unarchive request is in flight.
let beforeArchiveRouteResolve: ((path: string) => void) | null = null
type MockRouteResponse = { status: number; body: unknown }
let archiveBatchResponse: MockRouteResponse = {
  status: 404,
  body: { error: 'not found' },
}
let unarchiveBatchResponse: MockRouteResponse = {
  status: 404,
  body: { error: 'not found' },
}
let linksRouteResponse: MockRouteResponse = {
  status: 404,
  body: { error: 'not found' },
}
let activeStatusSnapshot: Record<string, SessionStatus> | null = {}
let readActiveStatusSnapshot: (directory?: string | null) => Promise<Record<string, SessionStatus> | null> = async () => activeStatusSnapshot
const deletedCleanupIdentities: Array<{ runtimeKey: string; directory: string; sessionId: string }> = []
const movedSessionDirectories: Array<{ sessionID: string; directory: string }> = []
const queueMoves: Array<{ sessionId: string; directory: string }> = []
const tabMoves: Array<{ sessionId: string; directory: string }> = []
const folderMoves: Array<{ sessionId: string; directory: string; worktree: string | null }> = []
const worktreeMetadataCalls: Array<{ sessionID: string; metadata: WorktreeMetadata | null; cwd?: string }> = []
let availableWorktreesByProject = new Map<string, WorktreeMetadata[]>()
const globalArchivedSessions: Session[] = []
let runtimeKey = "default-runtime"
let runtimeGeneration = 0
const permissionPolicy = new Map<string, boolean>()
let permissionPolicyRevision = 0
const goalObjectives = new Map<string, string>()
const AMBIGUOUS_TRANSPORT_FAILURE = Symbol("ambiguous-transport-failure")

const notFound = (kind: string) => Object.assign(new Error(`${kind}NotFoundError`), { status: 404 })

const sdkClient = {}

mock.module("@/lib/opencode/client", () => ({
  isOpencodeNotFound: (error: unknown) => error instanceof Error && "status" in error && error.status === 404,
  ascendingId: (prefix: string) => `${prefix}_${(idCounter += 1).toString(16).padStart(12, "0")}`,
  opencodeClient: {
    getDirectory: () => "/test/project",
    getSdkClient: () => sdkClient,
    captureSessionCleanup: async () => async () => undefined,
    getActiveSessionStatuses: mock((directory?: string | null) => readActiveStatusSnapshot(directory)),
    getSession: mock(async (sessionId: string, directory?: string | null): Promise<Session> => {
      replyCalls.push({ method: "session.get", params: { sessionID: sessionId, directory } })
      beforeSessionGetResolve?.()
      const readError = sessionReadErrorOnce
      if (readError) {
        sessionReadErrorOnce = null
        throw readError
      }
      const record = sessionRecords.get(sessionId) ?? fetchedSessionRecords.get(sessionId)
      const gate = sessionReadGate
      if (gate) {
        sessionReadGate = null
        gatedSessionReadStarted = true
        await gate
      }
      if (!record) throw notFound("Session")
      return record
    }),
    getSessionMessage: mock(async (sessionId: string, messageId: string, directory?: string | null) => {
      replyCalls.push({ method: "session.message", params: { sessionID: sessionId, messageID: messageId, directory } })
      if (!sessionMessageRead) throw notFound("Message")
      return sessionMessageRead(sessionId, messageId)
    }),
    getSessionMessages: mock(async (
      sessionId: string,
      options?: { limit?: number; cursor?: string },
      directory?: string | null,
    ) => {
      replyCalls.push({ method: "session.messages", params: { sessionID: sessionId, directory, limit: options?.limit, cursor: options?.cursor } })
      await messageReadGate
      const page = cursorMessagePages ? cursorMessagePages[Number(options?.cursor ?? "0")] : undefined
      afterMessagePageRead?.()
      if (page instanceof Error) throw page
      if (page) return page
      return { items: sessionMessageRecords.get(sessionId) ?? [], cursor: {} }
    }),
    createSession: mock(async (params: Record<string, unknown>, directory?: string | null): Promise<Session> => {
      replyCalls.push({ method: "session.create", params: { ...params, directory } })
      return sessionRecords.get("created") ?? ({ id: "created" } as Session)
    }),
    deleteSession: mock(async (sessionId: string, directory?: string | null) => {
      replyCalls.push({ method: "session.delete", params: { sessionID: sessionId, directory } })
      // Lets a test switch runtime while the delete is in flight, so the action
      // observes the change only after awaiting (or catching) the response.
      beforeSessionDeleteResolve?.(sessionId)
      await sessionDeleteGates.get(sessionId)
      if (sessionDeleteError) throw sessionDeleteError
      return true
    }),
    renameSession: mock(async (sessionId: string, title: string, directory?: string | null) => {
      replyCalls.push({ method: "session.rename", params: { sessionID: sessionId, title, directory } })
      const record = sessionRecords.get(sessionId)
      if (record) sessionRecords.set(sessionId, { ...record, title })
    }),
    moveSession: mock(async (sessionId: string, directory: string) => {
      replyCalls.push({ method: "session.move", params: { sessionID: sessionId, directory } })
      const error = sessionMoveErrorsById.get(sessionId)
      if (error) throw error
      sessionMoveBeforeResponse?.(sessionId, directory)
    }),
    abortSession: mock(async (sessionId: string, directory?: string | null) => {
      replyCalls.push({ method: "session.abort", params: { sessionID: sessionId, directory } })
      return true
    }),
    readRevertRestorePaths: mock(async (sessionId: string, _messageId: string | null, directory: string) => ({
      directory,
      files: restorePaths.get(sessionId) ?? [],
    })),
    stageRevert: mock(async (sessionId: string, messageId: string, options?: { directory?: string | null }) => {
      replyCalls.push({
        method: "session.revert.stage",
        params: { sessionID: sessionId, messageID: messageId, directory: options?.directory },
      })
      await stageRevertGate
      await stageRevertGates.get(sessionId)
      if (failingRevertSessionIds.has(sessionId)) throw new Error("session.revert.stage failed (500): rejected")
      await restoreWorkspaceFiles?.(sessionId)
      // Mirror the server: staging records the marker on the session, which is
      // what the action re-reads through `getSession` afterwards.
      const record = sessionRecords.get(sessionId)
      sessionRecords.set(sessionId, { ...(record ?? sessionFixture(sessionId)), revert: { messageID: messageId } })
      if (lostStageResponseSessionIds.has(sessionId)) throw new Error("session.revert.stage: network error")
      return { messageID: messageId }
    }),
    commitRevert: mock(async () => { commitRevertCalls++; await commitRevertGate; if (commitRevertError) throw commitRevertError }),
    clearRevert: mock(async (sessionId: string) => {
      const record = sessionRecords.get(sessionId)
      if (record) sessionRecords.set(sessionId, { ...record, revert: undefined })
    }),
    forkSession: mock(async (
      sessionId: string,
      options?: { before?: string; directory?: string | null },
    ): Promise<Session> => {
      replyCalls.push({
        method: "session.fork",
        params: { sessionID: sessionId, messageID: options?.before, directory: options?.directory },
      })
      beforeSessionForkResolve?.()
      if (sessionForkError) throw sessionForkError
      if (!sessionForkResult) throw new Error("Missing fork session fixture")
      return sessionForkResult
    }),
    replyToPermission: mock(async (
      sessionId: string,
      requestId: string,
      reply: string,
      options?: { directory?: string | null; message?: string },
    ) => {
      replyCalls.push({
        method: "permission.reply",
        params: { sessionID: sessionId, requestID: requestId, reply, directory: options?.directory, message: options?.message },
      })
      if (permissionReplyGate) await permissionReplyGate
      if (permissionReplyError) throw permissionReplyError
      return true
    }),
    replyToForm: mock(async (
      sessionId: string,
      formId: string,
      answer: Record<string, unknown>,
      directory?: string | null,
    ) => {
      replyCalls.push({ method: "form.reply", params: { sessionID: sessionId, formID: formId, answer, directory } })
      formReplyGate?.()
      if (formReplyError) throw formReplyError
      return true
    }),
    applySendSelection: mock(async (
      sessionId: string,
      selection: { model?: { providerID: string; id: string; variant?: string | null }; agent?: string },
      directory?: string | null,
      _runtimeKey?: string,
    ) => {
      // The real entry checks the agent against the folder's list before it
      // switches anything; mirror that so the unavailable-agent case behaves.
      if (selection.agent && agentUnavailableForSelection) throw new AgentUnavailableError(selection.agent, directory ?? undefined)
      if (selectionApplyError) throw selectionApplyError
      await selectionApplyGate?.()
      if (selection.model || selection.agent) {
        replyCalls.push({ method: "selection.apply", params: { sessionID: sessionId, selection, directory } })
      }
    }),
    cancelForm: mock(async (sessionId: string, formId: string, directory?: string | null, message?: string) => {
      replyCalls.push({ method: "form.cancel", params: { sessionID: sessionId, formID: formId, directory, message } })
      formReplyGate?.()
      if (formCancelGate) await formCancelGate
      if (formCancelError) throw formCancelError
      return true
    }),
  },
}))

let idCounter = 0

// Mock useConfigStore. The composer selection fields are configurable per
// test: the form reply applies whatever the composer now shows (#6053).
type ComposerSelectionState = {
  currentProviderId: string
  currentModelId: string
  currentVariant?: string
  variantOverride?: string | null
  currentAgentName?: string
}
let configState: ComposerSelectionState = { currentProviderId: "", currentModelId: "" }
let configConnected = true
const configSubscribers = new Set<(state: { isConnected: boolean }) => void>()
const setConfigConnected = (connected: boolean) => {
  configConnected = connected
  for (const listener of [...configSubscribers]) listener({ isConnected: connected })
}
// Agents listed in the folder catalog for the current test; empty by default
// (nothing listed) so the unchanged-agent-not-in-catalog case passes through.
let listedAgents: string[] = []
mock.module("@/stores/useConfigStore", () => ({
  useConfigStore: {
    getState: () => ({
      isConnected: configConnected,
      hasEverConnected: true,
      currentProviderId: configState.currentProviderId,
      currentModelId: configState.currentModelId,
      currentVariant: configState.currentVariant,
      currentVariantSelection: { override: configState.variantOverride },
      currentAgentName: configState.currentAgentName,
    }),
    subscribe: (listener: (state: { isConnected: boolean }) => void) => {
      configSubscribers.add(listener)
      return () => {
        configSubscribers.delete(listener)
      }
    },
  },
  selectConfigAgentsForDirectory: () => listedAgents.map((id) => ({ id })),
  selectProvidersForDirectory: () => [],
  selectCatalogLoadedForDirectory: () => true,
}))

// The session the main chat shows; the composer in the config store is its own.
let mainSessionId: string | null = null

// Mock useSessionUIStore
type RecordedSend = {
  content: string
  providerID: string
  modelID: string
  agent?: string
  variant?: string | null
  queuedGoal?: null
  target?: { runtimeKey: string; sessionId: string; directory: string }
  metadata?: Metadata
}
const sendMessageCalls: RecordedSend[] = []
let sendMessageBehavior: () => Promise<void> = async () => {}

mock.module("./session-ui-store", () => ({
  useSessionUIStore: {
    getState: () => ({
      getDirectoryForSession: (sessionId: string) => {
        if (sessionId === "session-a") return "/test/project"
        if (sessionId === "session-b") return "/other/project"
        return null
      },
      currentSessionId: mainSessionId,
      setCurrentSession: (sessionId: string | null, directoryHint?: string | null) => {
        selectedSessions.push({ sessionId, directoryHint })
      },
      markSessionAsOpenChamberCreated: () => {},
      availableWorktreesByProject,
      nestedSessionOwners: new Map(),
      setWorktreeMetadata: (sessionID: string, metadata: WorktreeMetadata | null, cwd?: string) => {
        worktreeMetadataCalls.push({ sessionID, metadata, cwd })
      },
      setSessionDirectory: (sessionID: string, directory: string) => {
        movedSessionDirectories.push({ sessionID, directory })
      },
      sendMessage: async (
        content: string,
        providerID: string,
        modelID: string,
        agent?: string,
        attachments?: void,
        agentMentionName?: void,
        additionalParts?: void,
        variant?: string | null,
        inputMode?: void,
        options?: { userInitiated?: boolean; queuedGoal?: null; target?: { runtimeKey: string; sessionId: string; directory: string }; metadata?: Metadata },
      ) => {
        sendMessageCalls.push({ content, providerID, modelID, agent, variant, queuedGoal: options?.queuedGoal, target: options?.target, metadata: options?.metadata })
        await sendMessageBehavior()
      },
    }),
  },
}))

// Mock useSelectionStore (the model fallback for a recovered answer, and a
// session's own picks for a form reply)
const settledModelPicks: string[] = []
const selectionPicks = {
  models: new Map<string, { providerId: string; modelId: string }>(),
  agents: new Map<string, string>(),
  efforts: new Map<string, string | null>(),
  switched: false,
  settled: settledModelPicks,
}
mock.module("./selection-store", () => ({
  useSelectionStore: {
    getState: () => ({
      getSessionModelSelection: () => null,
      getSessionAgentSelection: () => null,
      getSessionModelPick: (sessionId: string) => selectionPicks.models.get(sessionId) ?? null,
      getSessionAgentPick: (sessionId: string) => selectionPicks.agents.get(sessionId) ?? null,
      getAgentModelVariantForSession: (sessionId: string, agent: string, providerId: string, modelId: string) =>
        selectionPicks.efforts.get(`${sessionId}/${agent}/${providerId}/${modelId}`),
      isSessionModelSwitched: () => selectionPicks.switched,
      captureSessionModelPickSettlement: (sessionId: string, providerId: string, modelId: string) => () => {
        selectionPicks.settled.push(`${sessionId}:${providerId}/${modelId}`)
      },
    }),
  },
}))

// Mock useInputStore
const inputState: Pick<InputState,
  "pendingComposerRestore" | "pendingInputText" | "pendingInputMode" | "pendingInputTarget" | "pendingSessionRestores" | "setPendingSessionRestore" | "attachedFiles"
  | "clearAttachedFiles" | "addRestoredAttachment" | "getAttachedFiles" | "setAttachedFiles"
> = {
  pendingComposerRestore: null,
  pendingInputText: "",
  pendingInputMode: "replace",
  pendingInputTarget: null,
  pendingSessionRestores: new Map(),
  setPendingSessionRestore: (sessionId, text) => {
    if (text === null) inputState.pendingSessionRestores.delete(sessionId)
    else inputState.pendingSessionRestores.set(sessionId, text)
  },
  attachedFiles: [],
  clearAttachedFiles: () => {
    inputState.attachedFiles = []
  },
  setAttachedFiles: (files) => {
    inputState.attachedFiles = files
  },
  getAttachedFiles: () => inputState.attachedFiles,
  addRestoredAttachment: (attachment) => {
    inputState.attachedFiles = [...inputState.attachedFiles, {
      id: attachment.url,
      file: new File([], attachment.filename, { type: attachment.mimeType }),
      dataUrl: attachment.url,
      mimeType: attachment.mimeType,
      filename: attachment.filename,
      size: 0,
      source: "server",
    }]
  },
}

mock.module("./input-store", () => ({
  useInputStore: {
    getState: () => inputState,
    setState: (patch: Partial<typeof inputState>) => Object.assign(inputState, patch),
  },
}))

mock.module("@/stores/useInlineCommentDraftStore", () => ({
  useInlineCommentDraftStore: {
    getState: () => ({
      getDrafts: () => [],
      clearDrafts: () => {},
      restoreDrafts: () => {},
      addDraft: () => {},
    }),
  },
}))

mock.module("@/lib/messages/contextParts", () => ({
  draftFromContextPayload: () => null,
  readContextPart: () => null,
}))

mock.module("@/stores/messageQueueStore", () => ({
  createMessageQueueTarget: (sessionId: string, directory: string) => ({ runtimeKey, directory, sessionId }),
  useMessageQueueStore: {
    getState: () => ({
      followSessionMove: (destination: { sessionId: string; directory: string }) => {
        queueMoves.push({ sessionId: destination.sessionId, directory: destination.directory })
      },
    }),
  },
}))

mock.module("@/stores/useSessionFoldersStore", () => ({
  useSessionFoldersStore: {
    getState: () => ({
      followSessionMove: (sessionId: string, directory: string, worktree: string | null) => {
        folderMoves.push({ sessionId, directory, worktree })
      },
    }),
  },
}))

mock.module("@/lib/sessionTabs", () => ({
  followSessionTabMove: (sessionId: string, directory: string) => {
    tabMoves.push({ sessionId, directory })
  },
}))

mock.module("@/stores/useGlobalSessionsStore", () => ({
  resolveGlobalSessionDirectory: (session: SessionWithDirectory) => session.directory ?? session.project?.worktree ?? null,
  mergeSessionDirectoryMetadata: (incoming: Session, existing?: SessionWithDirectory | null): SessionWithDirectory => {
    if (!existing) return incoming as SessionWithDirectory
    const next = { ...(incoming as SessionWithDirectory) }
    if (!next.directory && existing.directory) next.directory = existing.directory
    if (!next.project && existing.project) next.project = existing.project
    if (next.project && !next.project.worktree && existing.project?.worktree) {
      next.project = { ...next.project, worktree: existing.project.worktree }
    }
    return next
  },
  useGlobalSessionsStore: {
    getState: () => ({
      activeSessions: globalActiveSessions,
      archivedSessions: globalArchivedSessions,
      entityById: new Map([...globalActiveSessions, ...globalArchivedSessions].map((session) => [session.id, session])),
      hasLoaded: globalHasLoaded,
      upsertSession: (session: Session) => {
        globalUpsertedSessions.push(session)
        globalActiveSessions = globalActiveSessions.map((held) => (held.id === session.id ? session : held))
        globalArchivedSessions.forEach((held, index) => { if (held.id === session.id) globalArchivedSessions[index] = session })
      },
      upsertSessions: (sessions: Session[]) => {
        globalUpsertedSessionBatches.push(sessions)
        globalUpsertedSessions.push(...sessions)
      },
      removeSessions: (ids: Iterable<string>) => {
        globalRemovedSessionIds.push(...ids)
        afterGlobalRemove?.()
      },
    }),
  },
}))

mock.module("@/lib/runtime-fetch", () => ({
  runtimeFetch: async (path: string, init?: { body?: string; directory?: string }) => {
    if (path === "/api/version" || path === "/api/openchamber/node/version" || /^\/api\/spaces\/[^/]+\/version$/.test(path)) {
      if (conversationOnlyRewindSupport === undefined) return new Response(null, { status: 503 })
      if (conversationOnlyRewindSupport === 404) return new Response(null, { status: 404 })
      const capabilities = conversationOnlyRewindSupport === true ? ["api.session-revert-conversation-only.v1"] : []
      const compatibility = conversationOnlyRewindSupport === "legacy"
        ? { capabilities }
        : { capabilities, pendingCapabilities: [] }
      return Response.json({ compatibility })
    }
    if (path === "/api/fs/reverted-folders/check-restore" && init?.directory) {
      const files = JSON.parse(String(init.body)).files
      return Response.json(await checkRevertRestorePaths(init.directory, files, { fsPromises, path: nodePath }))
    }
    const payload = JSON.parse(String(init?.body ?? "{}"))
    const conversation = /^\/api\/session\/([^/]+)\/revert\/conversation-only$/.exec(path)
    if (conversation) {
      const sessionID = decodeURIComponent(conversation[1])
      const record = sessionRecords.get(sessionID)
      if (!record) return new Response(null, { status: 404 })
      if (record.revert?.snapshot && record.revert.files?.length) {
        return Response.json({ code: "openchamber:staged-file-revert" }, { status: 409 })
      }
      const previous = payload.clear ? payload.messageID : payload.expectedMessageID
      const partID = "openchamber:conversation-revert:v1"
      if (previous && (record.revert?.partID !== partID || record.revert.messageID !== previous)) {
        return new Response(null, { status: 409 })
      }
      const revert = { messageID: String(payload.messageID), partID, files: [] }
      sessionRecords.set(sessionID, { ...record, revert: payload.clear ? undefined : revert })
      openchamberRouteRequests.push({ path, body: payload })
      return Response.json({ data: revert })
    }
    openchamberRouteRequests.push({ path, body: payload })
    beforeArchiveRouteResolve?.(path)
    if (path.startsWith("/api/goals/objective/")) {
      const sessionId = path.slice("/api/goals/objective/".length)
      if (typeof payload.content === "string") goalObjectives.set(sessionId, payload.content)
      return Response.json({ content: goalObjectives.get(sessionId) })
    }
    if (path.startsWith("/api/permission-auto-accept")) {
      const sessionId = path.split("/sessions/")[1]
      if (sessionId) {
        permissionPolicy.set(decodeURIComponent(sessionId), payload.enabled)
        permissionPolicyRevision += 1
      }
      return Response.json({ sessions: Object.fromEntries(permissionPolicy), revision: permissionPolicyRevision })
    }
    const answer = path.endsWith("/unarchive")
      ? unarchiveBatchResponse
      : path.endsWith("/links")
        ? linksRouteResponse
        : archiveBatchResponse
    return new Response(JSON.stringify(answer.body), {
      status: answer.status,
      headers: { "content-type": "application/json" },
    })
  },
}))

const { serverCapabilities } = await import("@/lib/opencode/server-capabilities")

mock.module("./global-session-status", () => ({
  useGlobalSessionStatusStore: {
    getState: () => ({
      statusById: new Map<string, { type: string }>(),
    }),
  },
  applyGlobalSessionStatusSnapshot: () => {},
  getDirectoryOwnedSessionIds: () => [],
}))

mock.module("./session-message-loader", () => ({
  getInitialPageSize: () => 100,
  getImperativeSessionMessageLoader: () => ({
    invalidateSession: () => {},
    ensure: async () => {},
    refreshTail: async () => { refreshStarted = true; await refreshGate },
    initializeCreatedSession: () => {},
    getSnapshot: () => ({ status: "ready" as const }),
  }),
}))

mock.module("../lib/runtime-switch", () => ({
  getRuntimeKey: () => runtimeKey,
  captureRuntimeInstance: () => {
    const captured = runtimeKey
    const generation = runtimeGeneration
    return () => captured === runtimeKey && generation === runtimeGeneration
  },
  switchRuntimeEndpoint: ({ runtimeKey: nextRuntimeKey }: { runtimeKey: string }) => {
    const previousRuntimeKey = runtimeKey
    if (nextRuntimeKey !== runtimeKey) runtimeGeneration += 1
    runtimeKey = nextRuntimeKey
    if (previousRuntimeKey !== nextRuntimeKey) {
      globalThis.window?.dispatchEvent?.(new Event("openchamber:runtime-endpoint-changed"))
    }
  },
  subscribeRuntimeEndpointWillChange: () => () => {},
  subscribeRuntimeEndpointChanged: () => () => {},
}))

mock.module("@/lib/relay/transport-error", () => ({
  ...transportErrors,
  markAmbiguousTransportFailure: (error: Error) => Object.assign(error, { [AMBIGUOUS_TRANSPORT_FAILURE]: true }),
  isAmbiguousTransportFailure: (error: unknown) => Boolean(
    error
    && typeof error === "object"
    && (error as { [AMBIGUOUS_TRANSPORT_FAILURE]?: boolean })[AMBIGUOUS_TRANSPORT_FAILURE],
  ),
}))

mock.module("./send-failure-classification", () => ({
  getErrorStatus: (error: unknown) => {
    if (!error || typeof error !== "object") return null
    const direct = (error as { status?: unknown }).status
    if (typeof direct === "number") return direct
    const response = (error as { response?: { status?: unknown } }).response
    return typeof response?.status === "number" ? response.status : null
  },
  isAmbiguousSendFailure: (error: unknown) => {
    if (error && typeof error === "object" && (error as { [AMBIGUOUS_TRANSPORT_FAILURE]?: boolean })[AMBIGUOUS_TRANSPORT_FAILURE]) {
      return true
    }

    const status = error && typeof error === "object"
      ? ((error as { status?: unknown }).status ?? (error as { response?: { status?: unknown } }).response?.status)
      : undefined
    if (status === 503 || status === 504 || status === 408) return true
    if (error instanceof TypeError) return true
    if (error instanceof DOMException && (error.name === "AbortError" || error.name === "TimeoutError")) return true

    const message = error instanceof Error
      ? error.message.toLowerCase()
      : typeof error === "string"
        ? error.toLowerCase()
        : ""
    return message.includes("timeout")
      || message.includes("timed out")
      || message.includes("failed to fetch")
      || message.includes("networkerror")
      || message.includes("network error")
      || message.includes("gateway timeout")
      || message.includes("econnreset")
      || message.includes("socket hang up")
  },
}))

mock.module("@/lib/chatDirectories", () => ({
  isChatDirectoryPath: () => false,
  deleteChatDirectory: async (directory: string) => {
    deletedChatDirectories.push(directory)
  },
}))

mock.module("./session-deletion-cleanup", () => ({
  cleanupPersistedSessionState: (identity: { runtimeKey: string; directory: string; sessionId: string }) => {
    deletedCleanupIdentities.push(identity)
  },
}))

// Lets a test place a session record where resolveSendSelection reads it.
let directoryStateOverride: ((directory?: string) => State | undefined) | null = null
mock.module("./sync-refs", () => ({
  getAllSyncSessionMap: () => sessionRecords,
  getDirectoryState: (directory?: string) => (directoryStateOverride ? directoryStateOverride(directory) : undefined),
  getSyncSessionDirectory: () => null,
  getAllSyncSessions: () => [],
  registerSessionDirectory: (sessionID: string, directory: string) => {
    registeredSessionDirectories.push({ sessionID, directory })
  },
}))

import { AgentUnavailableError } from "@/lib/opencode/agent-unavailable-error"
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch"
import { useProjectsStore } from "@/stores/useProjectsStore"
import { agentUnavailableFrom, isFormRequestNotFoundError } from "./form-request-error"
import { INITIAL_STATE } from "./types"
import type { State } from "./types"
import type { DirectoryStore } from "./child-store"
import type { AssistantMessage, Message, Metadata, Part, Session, SessionStatus, SyntheticMessage, ToolPart, UserMessage } from "@/lib/opencode/model"
import type { LinkedGuestIssue, LinkedIssue } from "@/lib/linkedIssues"
import { DEFERRED_ANSWER_LEAD_IN, DEFERRED_QUESTION_NOTE, noteQuestionFormSnapshot, resetRecoverableQuestions, useRecoverableQuestionsStore, type RecoveredQuestion } from "./recoverable-questions"
import { buildFormAnswer, type FormValues } from "../components/chat/formCardState"
import { serializeFormAnswerAsMarkdown } from "../components/chat/formSerializers"
import { createOptimisticItem } from "./optimistic"
import { applyDirectoryEvent } from "./event-reducer"

type OptimisticAddCall = { sessionID: string; directory?: string | null; message: Message; parts: Part[] }
type OptimisticRemoveCall = { sessionID: string; directory?: string | null; messageID: string }
type SessionWithDirectory = Session & {
  directory?: string | null
  project?: { worktree?: string | null }
}

type TestStoreApi<T> = {
  getState: () => T
  setState: (patch: Partial<T> | ((state: T) => Partial<T>)) => void
}

function createStore(
  permissions: Record<string, PermissionRequest[]>,
  state?: Partial<DirectoryStore>,
): TestStoreApi<DirectoryStore> {
  let currentState: DirectoryStore = {
    ...INITIAL_STATE,
    ...state,
    permission: permissions,
    patch: (partial) => setState(partial),
    replace: (next) => {
      currentState = { ...currentState, ...next }
    },
  }

  function setState(patch: Partial<DirectoryStore> | ((current: DirectoryStore) => Partial<DirectoryStore>)) {
    const nextPatch = typeof patch === "function" ? patch(currentState) : patch
    currentState = { ...currentState, ...nextPatch }
  }

  return {
    getState: () => currentState,
    setState,
  }
}

function createChildStores(entries: Array<[string, TestStoreApi<DirectoryStore>]>) {
  return {
    children: new Map(entries),
    ensureChild: (dir: string) => {
      const store = new Map(entries).get(dir)
      if (!store) throw new Error(`No store for ${dir}`)
      return store
    },
    getChild: (dir: string) => new Map(entries).get(dir),
  } as unknown as import("./child-store").ChildStoreManager
}

describe("live session writes and an in-flight directory list", () => {
  test("keeps an inserted fork and a mirrored link over a list read that started before them", async () => {
    const directory = "/test/project"
    const parent = sessionFixture("session-a")
    const sessionStore = createStore({}, { session: [parent] })
    const childStores = createChildStores([[directory, sessionStore]])
    const { setActionRefs } = await import("./session-actions")
    const { insertLiveSession, mirrorSessionIntoLiveStores } = await import("./live-session-writes")
    const { mergeBootstrapSessions } = await import("./reconnect-recovery")
    setActionRefs(childStores, () => directory)

    // The list read captures its baseline, then the /btw flow writes the fork and the link.
    const baselineRevision = sessionStore.getState().sessionRevision ?? 0
    const fork = sessionFixture("session-b")
    insertLiveSession(fork, directory)
    const linked = { ...parent, metadata: { openchamber: { btwSessionID: fork.id } } }
    mirrorSessionIntoLiveStores(linked, directory)

    // The list the read fetched holds neither write.
    const fetchedBeforeTheWrites = [parent]
    const written = sessionStore.getState()
    const { sessions } = mergeBootstrapSessions(fetchedBeforeTheWrites, fetchedBeforeTheWrites, written.session, {
      baselineRevision,
      eventRevision: written.sessionEventRevision,
      deletedRevision: written.sessionDeletedRevision,
    })

    expect(sessions.map((session) => session.id)).toEqual(["session-a", "session-b"])
    expect(sessions[0].metadata?.openchamber).toEqual({ btwSessionID: fork.id })
  })
})

describe("moveSessionToDirectory", () => {
  beforeEach(() => {
    replyCalls.length = 0
    registeredSessionDirectories.length = 0
    movedSessionDirectories.length = 0
    worktreeMetadataCalls.length = 0
    queueMoves.length = 0
    tabMoves.length = 0
    folderMoves.length = 0
    globalActiveSessions = []
    availableWorktreesByProject = new Map()
    globalUpsertedSessions.length = 0
    sessionMoveBeforeResponse = null
  })

  test("moves through the control plane and reconciles directory stores", async () => {
    const message = {
      id: "message-a",
      sessionID: "session-a",
      role: "user",
      time: { created: 1 },
    } as Message
    const part = {
      id: "part-a",
      messageID: "message-a",
      type: "text",
      text: "hello",
    } as Part
    const source = createStore({ "session-a": [{ id: "permission-a" }] as never }, {
      session: [{ id: "session-a", title: "Move me", directory: "/source" } as Session],
      sessionTotal: 1,
      session_status: { "session-a": { type: "idle" } },
      form: { "session-a": [{ id: "form-a" }] as never },
      message: { "session-a": [message] },
      part: { "message-a": [part] },
    })
    const destination = createStore({})
    const childStores = createChildStores([["/source", source], ["/destination", destination]])
    const { moveSessionToDirectory, setActionRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/source")

    await moveSessionToDirectory(source.getState().session[0], "/source", "/destination")

    expect(replyCalls.filter((call) => call.method === "session.move")).toEqual([{
      method: "session.move",
      params: { sessionID: "session-a", directory: "/destination" },
    }])
    expect(source.getState().session).toHaveLength(0)
    expect(source.getState().sessionTotal).toBe(0)
    expect(source.getState().session_status["session-a"]).toBe(undefined)
    expect(source.getState().permission["session-a"]).toBe(undefined)
    expect(source.getState().form["session-a"]).toBe(undefined)
    expect(source.getState().message["session-a"]).toBe(undefined)
    expect(source.getState().part["message-a"]).toBe(undefined)
    expect(destination.getState().session[0]?.id).toBe("session-a")
    expect(destination.getState().sessionTotal).toBe(1)
    expect((destination.getState().session[0] as SessionWithDirectory)?.directory).toBe("/destination")
    expect(destination.getState().session_status["session-a"]?.type).toBe("idle")
    expect(destination.getState().permission["session-a"]?.[0]?.id).toBe("permission-a")
    expect(destination.getState().form["session-a"]?.[0]?.id).toBe("form-a")
    expect(destination.getState().message["session-a"]?.[0]?.id).toBe("message-a")
    expect(destination.getState().part["message-a"]?.[0]?.id).toBe("part-a")
    expect(registeredSessionDirectories).toEqual([{ sessionID: "session-a", directory: "/destination" }])
    expect(movedSessionDirectories).toEqual([{ sessionID: "session-a", directory: "/destination" }])
    expect((globalUpsertedSessions[0] as SessionWithDirectory).directory).toBe("/destination")

    await moveSessionToDirectory(destination.getState().session[0], "/destination", "/source")

    expect(replyCalls.filter((call) => call.method === "session.move")[1]?.params.directory).toBe("/source")
    expect(source.getState().session[0]?.id).toBe("session-a")
    expect(source.getState().message["session-a"]?.[0]?.id).toBe("message-a")
    expect(source.getState().part["message-a"]?.[0]?.id).toBe("part-a")
    expect(destination.getState().session).toHaveLength(0)
    expect(destination.getState().message["session-a"]).toBe(undefined)
    expect(destination.getState().part["message-a"]).toBe(undefined)
  })

  test("keeps the move the session.moved event already applied", async () => {
    const message = { id: "message-a", sessionID: "session-a", role: "user", time: { created: 1 } } as Message
    const requested = { id: "session-a", title: "Before", directory: "/source" } as Session
    const source = createStore({}, {
      session: [{ ...requested, title: "Renamed", directory: "/destination" } as Session],
      sessionTotal: 1,
      message: { "session-a": [message] },
    })
    const destination = createStore({})
    const childStores = createChildStores([["/source", source], ["/destination", destination]])
    const { adoptSessionMove, moveSessionToDirectory, setActionRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/source")

    adoptSessionMove("session-a", "/source", "/destination")
    await moveSessionToDirectory(requested, "/source", "/destination")

    expect(source.getState().session).toHaveLength(0)
    expect(destination.getState().session).toHaveLength(1)
    expect(destination.getState().session[0]?.title).toBe("Renamed")
    expect(destination.getState().sessionTotal).toBe(1)
    expect(destination.getState().message["session-a"]?.[0]?.id).toBe("message-a")
    expect((globalUpsertedSessions.at(-1) as Session).title).toBe("Renamed")
  })

  test("keeps the server-confirmed destination when its move event arrives before the response", async () => {
    const requested: Session = {
      id: "session-a",
      projectID: "project",
      title: "Move me",
      directory: "/source",
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    }
    const source = createStore({}, { session: [requested], sessionTotal: 1 })
    const alias = createStore({})
    const real = createStore({})
    const childStores = createChildStores([["/source", source], ["/alias", alias], ["/real", real]])
    const { adoptSessionMove, moveSessionToDirectory, setActionRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/source")
    sessionMoveBeforeResponse = (sessionId) => adoptSessionMove(sessionId, "/source", "/real")

    const placed = await moveSessionToDirectory(requested, "/source", "/alias")

    expect(placed).toBe("/real")
    expect(replyCalls.filter((call) => call.method === "session.move").at(-1)?.params.directory).toBe("/alias")
    expect(source.getState().session).toHaveLength(0)
    expect(alias.getState().session).toHaveLength(0)
    expect(real.getState().session[0]?.directory).toBe("/real")
    expect(globalUpsertedSessions.at(-1)).toMatchObject({ id: "session-a", directory: "/real" })
    expect(registeredSessionDirectories.at(-1)).toEqual({ sessionID: "session-a", directory: "/real" })
    expect(queueMoves.at(-1)).toEqual({ sessionId: "session-a", directory: "/real" })
    expect(tabMoves.at(-1)).toMatchObject({ sessionId: "session-a", directory: "/real" })
  })

  test("publishes nothing locally when the caller's server changed during the move", async () => {
    const source = createStore({}, {
      session: [{
        id: "session-a",
        projectID: "project",
        title: "Move me",
        directory: "/source",
        cost: 0,
        tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        time: { created: 1, updated: 1 },
      }],
      sessionTotal: 1,
    })
    const destination = createStore({})
    const childStores = createChildStores([["/source", source], ["/destination", destination]])
    const { moveSessionToDirectory, setActionRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/source")

    await moveSessionToDirectory(source.getState().session[0], "/source", "/destination", () => false)

    expect(replyCalls.filter((call) => call.method === "session.move")).toHaveLength(1)
    expect(source.getState().session[0]?.id).toBe("session-a")
    expect(destination.getState().session).toHaveLength(0)
    expect(globalUpsertedSessions).toHaveLength(0)
  })

  test("moves an archived session's records without listing it in the destination", async () => {
    const message: Message = { id: "message-a", sessionID: "session-a", role: "user", time: { created: 1 } }
    const archived: Session = {
      id: "session-a", projectID: "project", title: "Archived", directory: "/source", cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1, archived: 2 },
    }
    const source = createStore({}, { session: [archived], sessionTotal: 1, message: { "session-a": [message] } })
    const destination = createStore({})
    const { moveSessionToDirectory, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/source", source], ["/destination", destination]]), () => "/source")

    await moveSessionToDirectory(archived, "/source", "/destination")

    expect(source.getState().session).toEqual([])
    expect(source.getState().sessionTotal).toBe(0)
    expect(destination.getState().session).toEqual([])
    expect(destination.getState().sessionTotal).toBe(0)
    expect(destination.getState().message["session-a"]).toEqual([message])
  })

  test("an event-applied move updates the global directory and the worktree attachment", async () => {
    // SAFETY: test fixture; only the worktree path and branch are read.
    const worktree = {
      path: "/destination",
      projectDirectory: "/repo",
      branch: "feature",
      label: "feature",
    } as WorktreeMetadata
    availableWorktreesByProject = new Map([["/repo", [worktree]]])
    const source = createStore({}, {
      // SAFETY: test fixture; the action reads id, title and directory.
      session: [{ id: "session-a", title: "Renamed", directory: "/destination" } as Session],
      sessionTotal: 1,
    })
    const destination = createStore({})
    const childStores = createChildStores([["/source", source], ["/destination", destination]])
    const { adoptSessionMove, setActionRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/source")

    adoptSessionMove("session-a", "/source", "/destination")

    expect(globalUpsertedSessions.at(-1)).toMatchObject({
      id: "session-a",
      title: "Renamed",
      directory: "/destination",
    })
    expect(worktreeMetadataCalls.at(-1)).toMatchObject({
      sessionID: "session-a",
      cwd: "/destination",
    })
    expect(worktreeMetadataCalls.at(-1)?.metadata?.path).toBe("/destination")
    expect(queueMoves).toEqual([{ sessionId: "session-a", directory: "/destination" }])
    expect(tabMoves).toEqual([{ sessionId: "session-a", directory: "/destination" }])
    expect(folderMoves).toEqual([{ sessionId: "session-a", directory: "/destination", worktree: "/destination" }])
  })

  test("an event-applied move of a session no open folder lists still moves its attachment, folders and tabs", async () => {
    // SAFETY: test fixture; only the worktree path and branch are read.
    const worktree = { path: "/destination", projectDirectory: "/repo", branch: "feature", label: "feature" } as WorktreeMetadata
    availableWorktreesByProject = new Map([["/repo", [worktree]]])
    // SAFETY: test fixture; the action reads id, title and directory.
    globalActiveSessions = [{ id: "session-a", title: "Elsewhere", directory: "/destination" } as Session]
    const destination = createStore({})
    const childStores = createChildStores([["/destination", destination]])
    const { adoptSessionMove, setActionRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/other")

    adoptSessionMove("session-a", "/source", "/destination")

    expect(destination.getState().session[0]?.id).toBe("session-a")
    expect(registeredSessionDirectories).toEqual([{ sessionID: "session-a", directory: "/destination" }])
    expect(worktreeMetadataCalls.at(-1)?.metadata?.path).toBe("/destination")
    expect(folderMoves).toEqual([{ sessionId: "session-a", directory: "/destination", worktree: "/destination" }])
    expect(tabMoves).toEqual([{ sessionId: "session-a", directory: "/destination" }])
  })

  test("an event-applied move out of a worktree clears the attachment", async () => {
    const source = createStore({}, {
      // SAFETY: test fixture; the action reads id, title and directory.
      session: [{ id: "session-a", title: "Renamed", directory: "/elsewhere" } as Session],
      sessionTotal: 1,
    })
    const destination = createStore({})
    const childStores = createChildStores([["/source", source], ["/elsewhere", destination]])
    const { adoptSessionMove, setActionRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/source")

    adoptSessionMove("session-a", "/source", "/elsewhere")

    expect(globalUpsertedSessions.at(-1)).toMatchObject({
      id: "session-a",
      directory: "/elsewhere",
    })
    expect(worktreeMetadataCalls.at(-1)).toMatchObject({
      sessionID: "session-a",
      metadata: null,
      cwd: "/elsewhere",
    })
  })
})

describe("confirmed session removal", () => {
  beforeEach(() => {
    replyCalls.length = 0
    globalUpsertedSessions.length = 0
    globalRemovedSessionIds.length = 0
    deletedCleanupIdentities.length = 0
    sessionDeleteError = null
    runtimeKey = "default-runtime"
    beforeSessionDeleteResolve = null
    sessionDeleteGates.clear()
    afterGlobalRemove = null
    beforeArchiveRouteResolve = null
    globalUpsertedSessionBatches.length = 0
    globalActiveSessions = []
    openchamberRouteRequests.length = 0
    archiveBatchResponse = { status: 404, body: { error: 'not found' } }
    globalHasLoaded = true
    deletedChatDirectories.length = 0
  })

  test("does not remove live or persisted state when delete fails", async () => {
    sessionDeleteError = new Error("delete failed")
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await deleteSession("session-a")).toBe(false)
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a"])
    expect(globalRemovedSessionIds).toEqual([])
    expect(deletedCleanupIdentities).toEqual([])
  })

  test("cleans persisted state after the server confirms deletion", async () => {
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await deleteSession("session-a")).toBe(true)
    expect(source.getState().session).toEqual([])
    expect(globalRemovedSessionIds).toEqual(["session-a"])
    expect(deletedCleanupIdentities).toHaveLength(1)
    expect({
      directory: deletedCleanupIdentities[0]?.directory,
      sessionId: deletedCleanupIdentities[0]?.sessionId,
    }).toEqual({ directory: "/test/project", sessionId: "session-a" })
  })

  test("scopes persisted cleanup to the runtime captured when the delete started", async () => {
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { getRuntimeKey, switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://delete-scope.test", runtimeKey: "delete-scope" })
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await deleteSession("session-a")).toBe(true)
    // The cleanup identity must carry the captured runtime, which is what lets
    // cleanupPersistedSessionState reject a stale identity instead of comparing
    // the live runtime key with itself.
    expect(deletedCleanupIdentities[0]?.runtimeKey).toBe("delete-scope")
    expect(deletedCleanupIdentities[0]?.runtimeKey).toBe(getRuntimeKey())
  })

  test("rejects a delete response that arrives after a runtime switch", async () => {
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://delete-runtime-a.test", runtimeKey: "delete-runtime-a" })
    beforeSessionDeleteResolve = () => {
      switchRuntimeEndpoint({ apiBaseUrl: "http://delete-runtime-b.test", runtimeKey: "delete-runtime-b" })
    }
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await deleteSession("session-a")).toBe(false)
    // Session IDs are not unique across runtimes: committing here could evict an
    // unrelated session and erase its queue, todos, drafts, folders, and pins.
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a"])
    expect(globalRemovedSessionIds).toEqual([])
    expect(deletedCleanupIdentities).toEqual([])
  })

  test("does not treat a 404 as an already-completed deletion after a runtime switch", async () => {
    sessionDeleteError = Object.assign(new Error("not found"), { status: 404 })
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://delete-404-a.test", runtimeKey: "delete-404-a" })
    beforeSessionDeleteResolve = () => {
      switchRuntimeEndpoint({ apiBaseUrl: "http://delete-404-b.test", runtimeKey: "delete-404-b" })
    }
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    // A 404 only proves "already deleted" for the captured runtime. After a
    // switch it describes the wrong runtime, so it must not commit cleanup.
    expect(await deleteSession("session-a")).toBe(false)
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a"])
    expect(globalRemovedSessionIds).toEqual([])
    expect(deletedCleanupIdentities).toEqual([])
  })

  test("still treats a 404 as an already-completed deletion while the runtime is stable", async () => {
    sessionDeleteError = Object.assign(new Error("not found"), { status: 404 })
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await deleteSession("session-a")).toBe(true)
    expect(source.getState().session).toEqual([])
    expect(globalRemovedSessionIds).toEqual(["session-a"])
    expect(deletedCleanupIdentities).toHaveLength(1)
  })

  test("keeps committed deletions and fails the ones answered after a runtime change", async () => {
    const source = createStore({}, {
      session: [
        { id: "session-a", directory: "/test/project", time: { created: 1 } } as Session,
        { id: "session-b", directory: "/test/project", time: { created: 1 } } as Session,
        { id: "session-c", directory: "/test/project", time: { created: 1 } } as Session,
      ],
    })
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://delete-batch-a.test", runtimeKey: "delete-batch-a" })
    let releaseLater = () => {}
    const later = new Promise<void>((resolve) => { releaseLater = resolve })
    sessionDeleteGates.set("session-b", later)
    sessionDeleteGates.set("session-c", later)
    const { deleteSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const firstCommitted = new Promise<void>((resolve) => { afterGlobalRemove = resolve })
    const pending = deleteSessions(["session-a", "session-b", "session-c"])
    await firstCommitted
    switchRuntimeEndpoint({ apiBaseUrl: "http://delete-batch-b.test", runtimeKey: "delete-batch-b" })
    releaseLater()
    const result = await pending

    // The deletes go out together. session-a was committed before the switch;
    // the answers for session-b and session-c arrive after it, are stale and
    // touch nothing, so both are reported as failures.
    expect(result).toEqual({ deletedIds: ["session-a"], failedIds: ["session-b", "session-c"] })
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-b", "session-c"])
    expect(globalRemovedSessionIds).toEqual(["session-a"])
    expect(replyCalls.filter((call) => call.method === "session.delete").map((call) => call.params.sessionID))
      .toEqual(["session-a", "session-b", "session-c"])
  })

  const chatDirectory = "/home/user/.config/openchamber/chats/2026-09-05/session-abc"
  const chatSession = (id: string, parentID?: string): Session => ({
    id,
    projectID: "project-chats",
    directory: chatDirectory,
    title: id,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
    parentID,
  })

  test("keeps a shared chat directory while another root session still uses it", async () => {
    const root = chatSession("chat-root")
    const fork = chatSession("chat-fork")
    globalActiveSessions = [root, fork]
    const source = createStore({}, { session: [root, fork] })
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[chatDirectory, source]]), () => chatDirectory)

    expect(await deleteSession("chat-root")).toBe(true)
    expect(deletedChatDirectories).toEqual([])

    globalActiveSessions = [fork]
    expect(await deleteSession("chat-fork")).toBe(true)
    expect(deletedChatDirectories).toEqual([chatDirectory])
  })

  test("removes the chat directory with its last root even though the root's own subagents share it", async () => {
    const root = chatSession("chat-root")
    const subagent = chatSession("chat-subagent", "chat-root")
    globalActiveSessions = [root, subagent]
    const source = createStore({}, { session: [root, subagent] })
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[chatDirectory, source]]), () => chatDirectory)

    expect(await deleteSession("chat-root")).toBe(true)
    expect(deletedChatDirectories).toEqual([chatDirectory])
  })

  test("keeps the chat directory when the global cache cannot prove it is unused", async () => {
    const root = chatSession("chat-root")
    globalActiveSessions = [root]
    globalHasLoaded = false
    const source = createStore({}, { session: [root] })
    const { deleteSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[chatDirectory, source]]), () => chatDirectory)

    expect(await deleteSession("chat-root")).toBe(true)
    expect(deletedChatDirectories).toEqual([])
  })

  test("does not archive locally until the server returns the archived session", async () => {
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { archiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await archiveSession("session-a")).toBe(false)
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a"])
    expect(globalUpsertedSessions).toEqual([])
  })

  test("moves the session to archived state after server confirmation", async () => {
    archiveBatchResponse = {
      status: 200,
      body: { archived: [{ id: "session-a", archivedAt: 2 }], failedIds: [] },
    }
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { archiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await archiveSession("session-a")).toBe(true)
    expect(source.getState().session).toEqual([])
    expect((globalUpsertedSessions[0] as Session)?.time?.archived).toBe(2)
  })

  test("rejects an archive response that arrives after a runtime switch", async () => {
    archiveBatchResponse = {
      status: 200,
      body: { archived: [{ id: "session-a", archivedAt: 2 }], failedIds: [] },
    }
    const source = createStore({}, {
      session: [{ id: "session-a", directory: "/test/project", time: { created: 1 } } as Session],
    })
    const { getRuntimeKey, switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://archive-runtime-a.test", runtimeKey: "archive-runtime-a" })
    beforeArchiveRouteResolve = () => {
      switchRuntimeEndpoint({ apiBaseUrl: "http://archive-runtime-b.test", runtimeKey: "archive-runtime-b" })
    }
    const { archiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await archiveSession("session-a")).toBe(false)
    expect(getRuntimeKey()).toBe("archive-runtime-b")
    // The stale response must not reconcile the runtime the user switched to.
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a"])
    expect(globalUpsertedSessions).toEqual([])
  })

  test("fails the whole batch when the runtime changes while the request is in flight", async () => {
    archiveBatchResponse = {
      status: 200,
      body: {
        archived: [
          { id: "session-a", archivedAt: 2 },
          { id: "session-b", archivedAt: 2 },
        ],
        failedIds: [],
      },
    }
    const source = createStore({}, {
      session: [
        { id: "session-a", directory: "/test/project", time: { created: 1 } } as Session,
        { id: "session-b", directory: "/test/project", time: { created: 1 } } as Session,
      ],
    })
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://archive-batch-a.test", runtimeKey: "archive-batch-a" })
    beforeArchiveRouteResolve = () => {
      switchRuntimeEndpoint({ apiBaseUrl: "http://archive-batch-b.test", runtimeKey: "archive-batch-b" })
    }
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await archiveSessions(["session-a", "session-b"])

    // The archive is one server request now, so a runtime switch mid-flight
    // discards the whole answer instead of leaving part of it applied.
    expect(result.archivedIds).toEqual([])
    expect(result.failedIds).toEqual(["session-a", "session-b"])
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a", "session-b"])
    expect(globalUpsertedSessions).toEqual([])
  })

  test("archives every session when the runtime stays stable", async () => {
    archiveBatchResponse = {
      status: 200,
      body: {
        archived: [
          { id: "session-a", archivedAt: 2 },
          { id: "session-b", archivedAt: 2 },
        ],
        failedIds: [],
      },
    }
    const source = createStore({}, {
      session: [
        { id: "session-a", directory: "/test/project", time: { created: 1 } } as Session,
        { id: "session-b", directory: "/test/project", time: { created: 1 } } as Session,
      ],
    })
    const { getRuntimeKey } = await import("../lib/runtime-switch")
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await archiveSessions(["session-a", "session-b"], {
      expectedRuntimeKey: getRuntimeKey(),
    })

    expect(result).toEqual({ archivedIds: ["session-a", "session-b"], failedIds: [] })
    expect(source.getState().session).toEqual([])
  })
})

/** A minimal active-session record: enough for the actions' store mirroring. */
const liveSession = (id: string, metadata?: Record<string, unknown>): Session => ({
  id,
  directory: "/test/project",
  time: { created: 1 },
  ...(metadata ? { metadata } : {}),
} as unknown as Session)

describe("archiving a batch through the server", () => {
  const archivedSession = (id: string) => ({ id, archivedAt: 2 })

  beforeEach(() => {
    replyCalls.length = 0
    globalUpsertedSessions.length = 0
    globalUpsertedSessionBatches.length = 0
    globalActiveSessions = []
    openchamberRouteRequests.length = 0
    beforeArchiveRouteResolve = null
    archiveBatchResponse = { status: 404, body: { error: "not found" } }
  })

  test("archives held sessions in one request and reconciles the stores once", async () => {
    globalActiveSessions = [liveSession("session-a"), liveSession("session-b")]
    archiveBatchResponse = {
      status: 200,
      body: { archived: [archivedSession("session-a"), archivedSession("session-b")], failedIds: [] },
    }
    const source = createStore({}, { session: [liveSession("session-a"), liveSession("session-b")] })
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await archiveSessions(["session-a", "session-b"])

    expect(result).toEqual({ archivedIds: ["session-a", "session-b"], failedIds: [] })
    expect(openchamberRouteRequests).toHaveLength(1)
    expect(openchamberRouteRequests[0].path).toBe("/api/openchamber/sessions/archive")
    expect(openchamberRouteRequests[0].body).toMatchObject({ directory: "/test/project", ids: ["session-a", "session-b"] })
    // The point of the batch: no per-session SDK call, and one store write for
    // the whole set instead of one per session.
    expect(replyCalls.filter((call) => call.method === "session.rename")).toEqual([])
    expect(globalUpsertedSessionBatches).toHaveLength(1)
    expect(source.getState().session).toEqual([])
    expect(source.getState().sessionRevision).toBe(1)
  })

  test("batches sessions held only by the live directory store", async () => {
    archiveBatchResponse = {
      status: 200,
      body: { archived: [archivedSession("session-a")], failedIds: [] },
    }
    const source = createStore({}, { session: [liveSession("session-a")] })
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await archiveSessions(["session-a"])

    expect(result).toEqual({ archivedIds: ["session-a"], failedIds: [] })
    expect(openchamberRouteRequests).toHaveLength(1)
    expect(openchamberRouteRequests[0].path).toBe("/api/openchamber/sessions/archive")
    expect(openchamberRouteRequests[0].body).toMatchObject({ directory: "/test/project", ids: ["session-a"] })
    expect(replyCalls.filter((call) => call.method === "session.rename")).toEqual([])
  })

  test("reports the sessions the server could not archive without losing the rest", async () => {
    globalActiveSessions = [liveSession("session-a"), liveSession("session-b")]
    archiveBatchResponse = {
      status: 200,
      body: { archived: [archivedSession("session-a")], failedIds: ["session-b"] },
    }
    const source = createStore({}, { session: [liveSession("session-a"), liveSession("session-b")] })
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await archiveSessions(["session-a", "session-b"])

    expect(result).toEqual({ archivedIds: ["session-a"], failedIds: ["session-b"] })
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-b"])
  })

  test("reports every session as failed when the runtime does not serve the route", async () => {
    globalActiveSessions = [liveSession("session-a"), liveSession("session-b")]
    archiveBatchResponse = { status: 501, body: { error: "not supported in VS Code" } }
    const source = createStore({}, { session: [liveSession("session-a"), liveSession("session-b")] })
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await archiveSessions(["session-a", "session-b"])

    // Archive is OpenChamber's own route now, so a runtime that does not serve
    // it cannot archive at all — the sessions stay put rather than vanishing
    // locally on an unconfirmed write.
    expect(result.archivedIds).toEqual([])
    expect(result.failedIds.sort()).toEqual(["session-a", "session-b"])
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a", "session-b"])
  })

  test("treats a malformed batch answer as unavailable instead of as an empty success", async () => {
    globalActiveSessions = [liveSession("session-a")]
    archiveBatchResponse = { status: 200, body: { archived: [{ title: "no id" }], failedIds: [] } }
    const source = createStore({}, { session: [liveSession("session-a")] })
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await archiveSessions(["session-a"])

    expect(result.archivedIds).toEqual([])
    expect(result.failedIds).toEqual(["session-a"])
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a"])
  })

  test("keeps review and btw sessions on the per-session path", async () => {
    const review = liveSession("session-review", { openchamber: { kind: "review", originalSessionID: "session-parent" } })
    const parentWithFork = liveSession("session-parent", { openchamber: { btwSessionID: "session-fork" } })
    globalActiveSessions = [liveSession("session-plain"), review, parentWithFork]
    archiveBatchResponse = {
      status: 200,
      body: { archived: [archivedSession("session-plain")], failedIds: [] },
    }
    const source = createStore({}, { session: [liveSession("session-plain"), review, parentWithFork] })
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    await archiveSessions(["session-plain", "session-review", "session-parent"])

    // Unlinking a partner rewrites another session's metadata, so those two
    // never travel in the shared batch: they each get their own request.
    const archiveRequests = openchamberRouteRequests.filter((request) => request.path.endsWith("/archive"))
    expect(archiveRequests.map((request) => request.body.ids)).toEqual([
      ["session-plain"],
      ["session-review"],
      ["session-parent"],
    ])
  })

  test("does not reconcile a batch answered after a runtime switch", async () => {
    globalActiveSessions = [liveSession("session-a")]
    archiveBatchResponse = {
      status: 200,
      body: { archived: [archivedSession("session-a")], failedIds: [] },
    }
    const source = createStore({}, { session: [liveSession("session-a")] })
    const { getRuntimeKey, switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://archive-bulk-a.test", runtimeKey: "archive-bulk-a" })
    const capturedRuntimeKey = getRuntimeKey()
    const { archiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const pending = archiveSessions(["session-a"], { expectedRuntimeKey: capturedRuntimeKey })
    switchRuntimeEndpoint({ apiBaseUrl: "http://archive-bulk-b.test", runtimeKey: "archive-bulk-b" })
    const result = await pending

    expect(result).toEqual({ archivedIds: [], failedIds: ["session-a"] })
    expect(source.getState().session.map((item) => item.id)).toEqual(["session-a"])
    expect(globalUpsertedSessionBatches).toEqual([])
  })
})

describe("linking items through the server", () => {
  const issue: LinkedIssue = {
    id: "owner/repo#12",
    number: 12,
    title: "Rail badge count",
    url: "https://github.com/owner/repo/issues/12",
    kind: "issue",
    author: "someone",
    linkedAt: 1,
  }
  const guestLink: LinkedGuestIssue = {
    id: "guest:linear:ENG-1",
    providerId: "linear",
    identifier: "ENG-1",
    title: "Spec",
    url: "https://linear.app/openchamber/issue/ENG-1",
    kind: "guest",
    thread: "issue",
    linkedAt: 2,
  }
  const guestEntry: LinkedIssue = guestLink

  beforeEach(() => {
    replyCalls.length = 0
    globalUpsertedSessions.length = 0
    registeredSessionDirectories.length = 0
    openchamberRouteRequests.length = 0
    linksRouteResponse = { status: 404, body: { error: "not found" } }
  })

  test("sends the operation to the links route and mirrors the answer into the stores", async () => {
    // The metadata is what the server answered, not a list the client computed
    // from its own read.
    const metadata = { openchamber: { linked_issues: [issue, guestEntry] } }
    linksRouteResponse = { status: 200, body: { metadata } }
    const source = createStore({}, { session: [liveSession("session-a")] })
    const { setLinkedIssue, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const updated = await setLinkedIssue("session-a", "/test/project", guestEntry, true)

    expect(openchamberRouteRequests).toHaveLength(1)
    expect(openchamberRouteRequests[0].path).toBe("/api/openchamber/sessions/session-a/links")
    expect(openchamberRouteRequests[0].body).toEqual({ entries: [guestEntry], linked: true })
    // No session read is spent computing the list.
    expect(replyCalls.filter((call) => call.method === "session.get")).toEqual([])
    expect(updated.metadata).toEqual(metadata)
    expect(globalUpsertedSessions).toHaveLength(1)
    expect(globalUpsertedSessions[0]).toMatchObject({ id: "session-a", metadata })
    expect(source.getState().session[0]?.metadata).toEqual(metadata)
    expect(registeredSessionDirectories.some((entry) => entry.sessionID === "session-a" && entry.directory === "/test/project")).toBe(true)
  })

  test("an extension link is in the stores by the time the call resolves", async () => {
    const metadata = { openchamber: { linked_issues: [guestEntry] } }
    linksRouteResponse = { status: 200, body: { metadata } }
    const source = createStore({}, { session: [liveSession("session-a")] })
    const { setActionRefs } = await import("./session-actions")
    const { updateExtensionSessionLinks } = await import("./extension-session-links")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await updateExtensionSessionLinks("session-a", "/test/project", {
      operation: "link",
      entry: guestLink,
      extension: { id: "linear", storageId: "linear-installation" },
      directory: "/test/project",
    })

    expect(result.outcome).toBe("updated")
    expect(globalUpsertedSessions.at(-1)).toMatchObject({ id: "session-a", metadata })
    expect(source.getState().session[0]?.metadata).toEqual(metadata)
    // A server older than extension links reads only `entries` and `linked`,
    // and links the item as it did before.
    expect(openchamberRouteRequests[0].body).toMatchObject({ entries: [guestLink], linked: true })
  })

  test("an extension link on a session no store holds writes without reading it", async () => {
    linksRouteResponse = { status: 200, body: { metadata: { openchamber: { linked_issues: [] } } } }
    const { updateExtensionSessionLinks } = await import("./extension-session-links")

    const result = await updateExtensionSessionLinks("session-unloaded", "/test/project", {
      operation: "unlink",
      url: guestEntry.url,
      extension: { id: "linear", storageId: "linear-installation", frameDirectory: "/test/project" },
    })

    expect(result.outcome).toBe("updated")
    expect(replyCalls.filter((call) => call.method === "session.get")).toEqual([])
    expect(globalUpsertedSessions).toEqual([])
    // An older server must refuse an unlink, never read it as a link.
    expect(openchamberRouteRequests[0].body).not.toHaveProperty("entries")
  })

  test("a targeted extension link gives an older server nothing it could write", async () => {
    // An older server has no project check, so it must refuse the call.
    linksRouteResponse = { status: 200, body: { metadata: { openchamber: { linked_issues: [guestEntry] } } } }
    const { updateExtensionSessionLinks } = await import("./extension-session-links")

    await updateExtensionSessionLinks("session-unloaded", "/test/project", {
      operation: "link",
      entry: guestLink,
      extension: { id: "linear", storageId: "linear-installation", frameDirectory: "/test/project" },
    })

    expect(openchamberRouteRequests[0].body).not.toHaveProperty("entries")
    expect(openchamberRouteRequests[0].body).not.toHaveProperty("linked")
  })

  test("adds every item of a batch in one request", async () => {
    const metadata = { openchamber: { linked_issues: [issue, guestEntry] } }
    linksRouteResponse = { status: 200, body: { metadata } }
    const source = createStore({}, { session: [liveSession("session-a")] })
    const { addLinkedIssues, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    await addLinkedIssues("session-a", "/test/project", [issue, guestEntry])

    expect(openchamberRouteRequests).toHaveLength(1)
    expect(openchamberRouteRequests[0].body).toEqual({ entries: [issue, guestEntry], linked: true })
  })

  test("reads the record only for display when no store holds it yet", async () => {
    const metadata = { openchamber: { linked_issues: [issue] } }
    linksRouteResponse = { status: 200, body: { metadata } }
    const record = liveSession("session-x")
    sessionRecords.set("session-x", record)
    const { setLinkedIssue } = await import("./session-actions")

    const updated = await setLinkedIssue("session-x", "/test/project", issue, true)

    // The read feeds the mirrored record only, and happens before the request:
    // the link list is the server's.
    expect(replyCalls.filter((call) => call.method === "session.get")).toHaveLength(1)
    expect(openchamberRouteRequests).toHaveLength(1)
    expect(updated.metadata).toEqual(metadata)
    expect(updated.id).toBe("session-x")
  })

  test("rejects before any network write when the display read fails for a session no store holds", async () => {
    const { setLinkedIssue, addLinkedIssues } = await import("./session-actions")

    // No store holds the session and the client cannot read it: the action
    // must reject before the links request leaves, so a rejection never
    // reports a link that landed on the server.
    await expect(setLinkedIssue("session-never-read", "/test/project", issue, true))
      .rejects.toThrow("SessionNotFoundError")
    await expect(addLinkedIssues("session-never-read", "/test/project", [issue]))
      .rejects.toThrow("SessionNotFoundError")
    expect(openchamberRouteRequests).toHaveLength(0)
    expect(globalUpsertedSessions).toEqual([])
  })

  test("rejects when the server cannot serve the route, like the callers' catch expects", async () => {
    linksRouteResponse = { status: 501, body: { error: "not supported in VS Code" } }
    const { setLinkedIssue, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", createStore({})]]), () => "/test/project")

    await expect(setLinkedIssue("session-a", "/test/project", issue, true))
      .rejects.toThrow("session link update failed")
    expect(globalUpsertedSessions).toEqual([])
  })

  test("treats a malformed answer as unavailable instead of as a success", async () => {
    linksRouteResponse = { status: 200, body: { nope: true } }
    const { setLinkedIssue, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", createStore({})]]), () => "/test/project")

    await expect(setLinkedIssue("session-a", "/test/project", issue, true))
      .rejects.toThrow("session link update failed")
    expect(globalUpsertedSessions).toEqual([])
  })
})

describe("session restore (unarchive)", () => {
  // The route answers with stamps; the full record comes from the archived
  // list the global store already holds.
  const restored = (id: string, directory: string, archivedAt: number | null = null) => {
    globalArchivedSessions.push({
      id,
      projectID: "project-main",
      directory,
      title: `Title ${id}`,
      time: { created: 1, updated: 1, archived: 5 },
    } as unknown as Session)
    return { id, archivedAt }
  }

  beforeEach(async () => {
    replyCalls.length = 0
    registeredSessionDirectories.length = 0
    movedSessionDirectories.length = 0
    globalUpsertedSessions.length = 0
    globalActiveSessions.length = 0
    globalArchivedSessions.length = 0
    openchamberRouteRequests.length = 0
    beforeArchiveRouteResolve = null
    unarchiveBatchResponse = { status: 404, body: { error: "not found" } }
    activeStatusSnapshot = {}
    readActiveStatusSnapshot = async () => activeStatusSnapshot
    runtimeKey = "default-runtime"
    globalHasLoaded = true
    deletedChatDirectories.length = 0
    const { resetSessionOrdering } = await import("./session-ordering")
    resetSessionOrdering()
  })

  test("does not restore locally until the server returns the restored session", async () => {
    const source = createStore({}, { session: [] })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    const { takeSessionActionFailure } = await import("./session-action-failures")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await unarchiveSession("session-a")).toBe(false)
    expect(takeSessionActionFailure(["session-a"])?.message).toContain("unarchive failed")
    expect(globalUpsertedSessions).toEqual([])
    expect(registeredSessionDirectories).toEqual([])
    const { useSessionOrderingStore } = await import("./session-ordering")
    expect(useSessionOrderingStore.getState().rankById.has("session-a")).toBe(false)
  })

  test("upserts the restored session and re-registers its directory after confirmation", async () => {
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", "/test/project")], failedIds: [] } }
    const source = createStore({}, { session: [] })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await unarchiveSession("session-a")).toBe(true)
    expect(openchamberRouteRequests).toHaveLength(1)
    expect(openchamberRouteRequests[0].path).toBe("/api/openchamber/sessions/unarchive")
    expect(openchamberRouteRequests[0].body).toMatchObject({ ids: ["session-a"] })
    expect((globalUpsertedSessions[0] as Session)?.time?.archived).toBeUndefined()
    expect((globalUpsertedSessions[0] as Session)?.title).toBe("Title session-a")
    expect(registeredSessionDirectories).toEqual([{ sessionID: "session-a", directory: "/test/project" }])
    const { useSessionOrderingStore } = await import("./session-ordering")
    const rank = useSessionOrderingStore.getState().rankById.get("session-a")
    expect(rank ?? 0).toBeGreaterThan(0)
  })

  test("restores a parent together with its archived subsessions", async () => {
    const parent = restored("parent", "/test/project")
    globalArchivedSessions.push(
      { ...sessionFixture("child"), directory: "/test/project", parentID: "parent", time: { created: 1, updated: 1, archived: 5 } } as unknown as Session,
      { ...sessionFixture("grandchild"), directory: "/test/project", parentID: "child", time: { created: 1, updated: 1, archived: 5 } } as unknown as Session,
    )
    beforeArchiveRouteResolve = (path) => {
      if (!path.endsWith("/unarchive")) return
      const ids = openchamberRouteRequests.at(-1)?.body.ids
      const id = Array.isArray(ids) ? String(ids[0]) : ""
      unarchiveBatchResponse = { status: 200, body: { restored: [id === "parent" ? parent : { id, archivedAt: null }], failedIds: [] } }
    }
    const source = createStore({}, { session: [] })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await unarchiveSession("parent")).toBe(true)
    expect(openchamberRouteRequests.map((request) => request.body.ids)).toEqual([["parent"], ["child"], ["grandchild"]])
  })

  test("restores linked reviews with the source while leaving archived forks untouched", async () => {
    globalArchivedSessions.push(
      { ...archivedFixture("review"), metadata: { openchamber: { kind: "review", originalSessionID: "session-a" } } },
      { ...archivedFixture("review-child"), parentID: "review" },
      { ...archivedFixture("fork"), fork: { sessionID: "session-a", boundary: { type: "through", messageID: "message" } } },
      { ...archivedFixture("promoted"), metadata: { openchamber: { btwPromoted: true } }, fork: { sessionID: "session-a", boundary: { type: "through", messageID: "message" } } },
    )
    beforeArchiveRouteResolve = (path) => {
      if (!path.endsWith("/unarchive")) return
      const ids = openchamberRouteRequests.at(-1)?.body.ids
      const id = Array.isArray(ids) ? String(ids[0]) : ""
      unarchiveBatchResponse = { status: 200, body: { restored: [{ id, archivedAt: null }], failedIds: [] } }
    }
    const source = createStore({}, { session: [] })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await unarchiveSession("session-a")).toBe(true)
    expect(openchamberRouteRequests.map((request) => request.body.ids)).toEqual([["session-a"], ["review"], ["review-child"]])
  })

  test("restores a subsession on its own when its parent is active", async () => {
    globalActiveSessions = [sessionFixture("parent")]
    globalArchivedSessions.push({ ...archivedFixture("child"), parentID: "parent" }, { ...archivedFixture("grandchild"), parentID: "child" })
    beforeArchiveRouteResolve = (path) => {
      if (!path.endsWith("/unarchive")) return
      const ids = openchamberRouteRequests.at(-1)?.body.ids
      unarchiveBatchResponse = { status: 200, body: { restored: [{ id: Array.isArray(ids) ? String(ids[0]) : "", archivedAt: null }], failedIds: [] } }
    }
    const source = createStore({}, { session: [] })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    // Its own archived subsessions come back with it.
    expect(await unarchiveSession("child")).toBe(true)
    expect(openchamberRouteRequests.map((request) => request.body.ids)).toEqual([["child"], ["grandchild"]])
  })

  test("never restores a subsession of an archived or unknown parent on its own", async () => {
    globalArchivedSessions.push(
      { ...sessionFixture("child"), directory: "/test/project", parentID: "parent", time: { created: 1, updated: 1, archived: 5 } } as unknown as Session,
    )
    unarchiveBatchResponse = { status: 200, body: { restored: [{ id: "child", archivedAt: null }], failedIds: [] } }
    const source = createStore({}, { session: [] })
    const { unarchiveSession, unarchiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await unarchiveSession("child")).toBe(false)
    expect(await unarchiveSessions(["child"])).toEqual({ restoredIds: [], failedIds: ["child"] })
    expect(openchamberRouteRequests).toEqual([])

    // The same once the parent is known and archived.
    globalArchivedSessions.push(archivedFixture("parent"))
    expect(await unarchiveSession("child")).toBe(false)
    expect(openchamberRouteRequests).toEqual([])

    // Undo puts back exactly what an archive just moved, subsessions included.
    expect(await unarchiveSessions(["child"], { undo: true })).toEqual({ restoredIds: ["child"], failedIds: [] })
  })

  test("archive then immediately restore recovers the running status instead of treating an old snapshot as idle", async () => {
    archiveBatchResponse = { status: 200, body: { archived: [{ id: "session-a", archivedAt: 2 }], failedIds: [] } }
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", "/test/project")], failedIds: [] } }
    activeStatusSnapshot = { "session-a": { type: "busy" } }
    const source = createStore({}, {
      session: [{ ...sessionFixture("session-a"), directory: "/test/project" }],
      session_status: { "session-a": { type: "busy" } },
      sessionStatusReady: true,
    })
    const { archiveSession, unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await archiveSession("session-a")).toBe(true)
    expect(source.getState().session_status["session-a"]).toBeUndefined()
    expect(source.getState().sessionStatusInvalidated?.["session-a"]).toBe(true)
    expect(await unarchiveSession("session-a")).toBe(true)
    expect(source.getState().session_status["session-a"]).toEqual({ type: "busy" })
    expect(source.getState().sessionStatusInvalidated?.["session-a"]).toBeUndefined()
  })

  test("reads the owning space's status before settling a restored session", async () => {
    const spaceDirectory = "/spaces/a1b2c3d4e5f6/app"
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", spaceDirectory)], failedIds: [] } }
    const source = createStore({}, { sessionStatusReady: true, sessionStatusInvalidated: { "session-a": true } })
    const statusReadDirectories: Array<string | null | undefined> = []
    readActiveStatusSnapshot = async (directory): Promise<Record<string, SessionStatus>> => {
      expect(source.getState().sessionStatusInvalidated?.["session-a"]).toBe(true)
      expect(source.getState().session_status["session-a"]).toBeUndefined()
      statusReadDirectories.push(directory)
      return directory === spaceDirectory ? { "session-a": { type: "busy" } } : {}
    }
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[spaceDirectory, source]]), () => "/test/project")

    expect(await unarchiveSession("session-a")).toBe(true)
    expect(statusReadDirectories).toEqual([spaceDirectory])
    expect(source.getState().session_status["session-a"]).toEqual({ type: "busy" })
    expect(source.getState().sessionStatusInvalidated?.["session-a"]).toBeUndefined()
  })

  test("a failed restore status read leaves the session unknown without undoing the restore", async () => {
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", "/test/project")], failedIds: [] } }
    activeStatusSnapshot = null
    const source = createStore({}, { sessionStatusReady: true, sessionStatusInvalidated: { "session-a": true } })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await unarchiveSession("session-a")).toBe(true)
    expect(source.getState().session_status["session-a"]).toBeUndefined()
    expect(source.getState().sessionStatusInvalidated?.["session-a"]).toBe(true)
  })

  test("a runtime switch during the status read keeps a confirmed restore in restoredIds", async () => {
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", "/test/project")], failedIds: [] } }
    const source = createStore({}, { sessionStatusReady: true, sessionStatusInvalidated: { "session-a": true } })
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    const { takeSessionActionFailure } = await import("./session-action-failures")
    const { unarchiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")
    takeSessionActionFailure(["session-a", "session-b"])
    readActiveStatusSnapshot = async () => {
      switchRuntimeEndpoint({ apiBaseUrl: "http://restore-status-runtime-b.test", runtimeKey: "restore-status-runtime-b" })
      return { "session-a": { type: "busy" } }
    }

    expect(await unarchiveSessions(["session-a", "session-b"])).toEqual({
      restoredIds: ["session-a"], failedIds: ["session-b"],
    })
    expect(globalUpsertedSessions).toHaveLength(1)
    expect(source.getState().session_status["session-a"]).toBeUndefined()
    expect(source.getState().sessionStatusInvalidated?.["session-a"]).toBe(true)
    expect(openchamberRouteRequests.map((request) => request.body.ids)).toEqual([["session-a"]])
    // A confirmed restore is not an action failure; the unattempted ID has no server error either.
    expect(takeSessionActionFailure(["session-a", "session-b"])).toBeNull()
  })

  test("a rejected status read cannot turn an already-confirmed restore into an action failure", async () => {
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", "/test/project")], failedIds: [] } }
    const source = createStore({}, { sessionStatusReady: true, sessionStatusInvalidated: { "session-a": true } })
    const { takeSessionActionFailure } = await import("./session-action-failures")
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")
    takeSessionActionFailure(["session-a"])
    readActiveStatusSnapshot = async () => { throw new Error("status read failed") }

    expect(await unarchiveSession("session-a")).toBe(true)
    expect(globalUpsertedSessions).toHaveLength(1)
    expect(source.getState().sessionStatusInvalidated?.["session-a"]).toBe(true)
    expect(takeSessionActionFailure(["session-a"])).toBeNull()
  })

  test("a status event during the restore read wins over its older snapshot", async () => {
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", "/test/project")], failedIds: [] } }
    let resolveSnapshot: (snapshot: Record<string, SessionStatus>) => void = () => undefined
    let notifyReadStart: () => void = () => undefined
    const readStarted = new Promise<void>((resolve) => { notifyReadStart = resolve })
    readActiveStatusSnapshot = () => {
      notifyReadStart()
      return new Promise((resolve) => { resolveSnapshot = resolve })
    }
    const source = createStore({}, { sessionStatusReady: true, sessionStatusInvalidated: { "session-a": true } })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const restoring = unarchiveSession("session-a")
    await readStarted
    source.setState({ session_status: { "session-a": { type: "busy" } }, sessionStatusInvalidated: {} })
    resolveSnapshot({})
    expect(await restoring).toBe(true)
    expect(source.getState().session_status["session-a"]).toEqual({ type: "busy" })
    expect(source.getState().sessionStatusInvalidated?.["session-a"]).toBeUndefined()
  })

  test("fails when the server keeps the session archived", async () => {
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", "/test/project", 2)], failedIds: [] } }
    const source = createStore({}, { session: [] })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    // A silent server-side no-op must surface as a failure, not a success toast.
    expect(await unarchiveSession("session-a")).toBe(false)
    expect(globalUpsertedSessions).toEqual([])
    expect(registeredSessionDirectories).toEqual([])
    const { useSessionOrderingStore } = await import("./session-ordering")
    expect(useSessionOrderingStore.getState().rankById.has("session-a")).toBe(false)
  })

  test("fails when the answer omits the session that was asked for", async () => {
    unarchiveBatchResponse = { status: 200, body: { restored: [], failedIds: ["session-a"] } }
    const source = createStore({}, { session: [] })
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await unarchiveSession("session-a")).toBe(false)
    expect(globalUpsertedSessions).toEqual([])
  })

  test("restores a worktree session into its own directory, not the parent project", async () => {
    const worktreeDirectory = "/projects/main/.worktrees/feature-a"
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-worktree", worktreeDirectory)], failedIds: [] } }

    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[worktreeDirectory, createStore({})]]), () => worktreeDirectory)

    expect(await unarchiveSession("session-worktree")).toBe(true)
    expect(movedSessionDirectories).toEqual([])
    expect(registeredSessionDirectories).toEqual([{ sessionID: "session-worktree", directory: worktreeDirectory }])
    expect((globalUpsertedSessions[0] as SessionWithDirectory).directory).toBe(worktreeDirectory)
  })

  test("rejects a restore response that arrives after a runtime switch", async () => {
    unarchiveBatchResponse = { status: 200, body: { restored: [restored("session-a", "/test/project")], failedIds: [] } }
    const source = createStore({}, { session: [] })
    const { getRuntimeKey, switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://restore-runtime-a.test", runtimeKey: "restore-runtime-a" })
    beforeArchiveRouteResolve = () => {
      switchRuntimeEndpoint({ apiBaseUrl: "http://restore-runtime-b.test", runtimeKey: "restore-runtime-b" })
    }
    const { unarchiveSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    expect(await unarchiveSession("session-a")).toBe(false)
    expect(getRuntimeKey()).toBe("restore-runtime-b")
    // The stale response must not reconcile the runtime the user switched to.
    expect(globalUpsertedSessions).toEqual([])
    expect(registeredSessionDirectories).toEqual([])
    const { useSessionOrderingStore } = await import("./session-ordering")
    expect(useSessionOrderingStore.getState().rankById.has("session-a")).toBe(false)
  })

  test("keeps confirmed sessions and fails the rest when the runtime changes mid-batch", async () => {
    unarchiveBatchResponse = {
      status: 200,
      body: {
        restored: [
          restored("session-a", "/test/project"),
          restored("session-b", "/test/project"),
        ],
        failedIds: [],
      },
    }
    const source = createStore({}, { session: [] })
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://restore-batch-a.test", runtimeKey: "restore-batch-a" })
    let requests = 0
    beforeArchiveRouteResolve = () => {
      requests += 1
      if (requests === 2) {
        switchRuntimeEndpoint({ apiBaseUrl: "http://restore-batch-b.test", runtimeKey: "restore-batch-b" })
      }
    }
    const { unarchiveSessions, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const result = await unarchiveSessions(["session-a", "session-b", "session-c"])

    // session-a was confirmed before the switch and stays restored; session-b's
    // response is stale and session-c is never attempted, so both are reported
    // as failures instead of being silently dropped.
    expect(result).toEqual({ restoredIds: ["session-a"], failedIds: ["session-b", "session-c"] })
    expect(globalUpsertedSessions).toHaveLength(1)
    // session-c must not reach the server after the runtime changed.
    expect(openchamberRouteRequests.map((request) => request.body.ids)).toEqual([["session-a"], ["session-b"]])
  })
})

describe("updateSessionTitle live state", () => {
  beforeEach(() => {
    replyCalls.length = 0
    globalUpsertedSessions.length = 0
    sessionRecords.clear()
  })

  test("updates the live directory store after renaming", async () => {
    const oldSession = { ...sessionFixture("session-a"), title: "Old Title" }
    const sessionStore = createStore({}, { session: [oldSession] })
    const childStores = createChildStores([["/test/project", sessionStore]])
    sessionRecords.set("session-a", oldSession)

    const { setActionRefs, updateSessionTitle } = await import("./session-actions")
    setActionRefs(childStores, () => "/current/project")

    await updateSessionTitle("session-a", "New Title")

    const renameCall = replyCalls.find((call) => call.method === "session.rename")
    expect(renameCall?.params.sessionID).toBe("session-a")
    expect(renameCall?.params.title).toBe("New Title")
    expect(renameCall?.params.directory).toBe("/test/project")
    // `session.update` answers with nothing, so the published record is the
    // re-read session rather than a locally patched copy.
    expect((globalUpsertedSessions[0] as Session)?.title).toBe("New Title")
    expect(sessionStore.getState().session[0].title).toBe("New Title")
  })

  test("renames a worktree session against its own directory, not the project root that indexes its status", async () => {
    const worktreeSession = { ...sessionFixture("session-wt"), directory: "/test/project/.worktrees/feature", title: "Old Title" }
    globalActiveSessions = [worktreeSession]
    sessionRecords.set("session-wt", worktreeSession)
    // The project root's store knows the session only through the status index
    // it receives for its worktrees; the session record itself lives elsewhere.
    const rootStore = createStore({}, { session: [], session_status: { "session-wt": { type: "idle" } } })
    const childStores = createChildStores([["/test/project", rootStore]])

    const { setActionRefs, updateSessionTitle } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await updateSessionTitle("session-wt", "New Title")

    const renameCall = replyCalls.find((call) => call.method === "session.rename")
    expect(renameCall?.params.directory).toBe("/test/project/.worktrees/feature")
    globalActiveSessions = []
  })
})

describe("optimisticSend target directory", () => {
  beforeEach(() => {
    replyCalls.length = 0
    commitRevertError = null
  })

  test("passes the prompt directory to optimistic state during session switch races", async () => {
    const currentStore = createStore({})
    const targetStore = createStore({})
    const childStores = createChildStores([
      ["/current/project", currentStore],
      ["/target/project", targetStore],
    ])
    let optimisticAdd: OptimisticAddCall | null = null
    let optimisticRemove: OptimisticRemoveCall | null = null
    let sentMessageID = ""

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/current/project")
    setOptimisticRefs(
      (input) => {
        optimisticAdd = input
      },
      (input) => {
        optimisticRemove = input
      },
    )

    await optimisticSend({
      sessionId: "session-new",
      directory: "/target/project",
      content: "hello",
      send: async (messageID) => {
        sentMessageID = messageID
      },
    })

    expect(optimisticAdd).not.toBeNull()
    const add = optimisticAdd as unknown as OptimisticAddCall
    expect(add.directory).toBe("/target/project")
    expect(add.sessionID).toBe("session-new")
    expect(add.message.id).toBe(sentMessageID)
    expect(optimisticRemove).toBe(null)
    expect(targetStore.getState().session_status["session-new"]?.type).toBe("busy")
    expect(currentStore.getState().session_status["session-new"]).toBe(undefined)
  })

  test("marks the prompt as being sent until its request settles, accepted or rejected", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    const { hasPromptInFlight } = await import("./prompts-in-flight")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(() => {}, () => {})

    let inFlightDuringSend = false
    await optimisticSend({
      sessionId: "session-cold",
      directory: "/target/project",
      content: "hello",
      send: async () => { inFlightDuringSend = hasPromptInFlight("session-cold") },
    })
    expect(inFlightDuringSend).toBe(true)
    expect(hasPromptInFlight("session-cold")).toBe(false)

    targetStore.setState({ session_status: { "session-cold": { type: "idle" } } })
    await expect(optimisticSend({
      sessionId: "session-cold",
      directory: "/target/project",
      content: "again",
      send: async () => { throw new Error("rejected") },
    })).rejects.toThrow("rejected")
    expect(hasPromptInFlight("session-cold")).toBe(false)
    expect(targetStore.getState().session_status["session-cold"]?.type).toBe("idle")
  })

  test("a failed retry keeps the context record the transcript already holds", async () => {
    const confirmed: SyntheticMessage = { id: "msg_000000000001Confirmed", role: "synthetic", sessionID: "session-retry", time: { created: 1 }, text: "conflict details" }
    const targetStore = createStore({}, { message: { "session-retry": [confirmed] } })
    const childStores = createChildStores([["/target/project", targetStore]])
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => {
        createOptimisticItem(input.message, [])
        targetStore.setState((state) => ({ message: { ...state.message, [input.sessionID]: [...(state.message[input.sessionID] ?? []), input.message] } }))
      },
      (input) => targetStore.setState((state) => ({ message: { ...state.message, [input.sessionID]: (state.message[input.sessionID] ?? []).filter((message) => message.id !== input.messageID) } })),
    )

    await expect(optimisticSend({
      sessionId: "session-retry",
      directory: "/target/project",
      content: "Resolve the conflicts",
      context: [{ id: confirmed.id, text: "conflict details" }, { text: "conflict payload" }],
      send: async () => { throw new Error("rejected") },
    })).rejects.toThrow("rejected")

    expect(targetStore.getState().message["session-retry"]?.map((message) => message.id)).toEqual([confirmed.id])
  })

  test("a failed retry keeps a context record OpenCode confirmed while the prompt was on its way", async () => {
    const arrives = "msg_000000000001Arrives"
    const targetStore = createStore({}, { message: { "session-retry": [] } })
    const childStores = createChildStores([["/target/project", targetStore]])
    const confirmed: string[] = []
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => {
        createOptimisticItem(input.message, [])
        targetStore.setState((state) => ({ message: { ...state.message, [input.sessionID]: [...(state.message[input.sessionID] ?? []), input.message] } }))
      },
      (input) => targetStore.setState((state) => ({ message: { ...state.message, [input.sessionID]: (state.message[input.sessionID] ?? []).filter((message) => message.id !== input.messageID) } })),
      (input) => confirmed.push(input.messageID),
    )

    await expect(optimisticSend({
      sessionId: "session-retry",
      directory: "/target/project",
      content: "Resolve the conflicts",
      context: [{ id: arrives, text: "conflict details" }, { text: "conflict payload" }],
      send: async () => {
        // OpenCode's record replaces the shadow, as the event reducer does when the echo arrives.
        targetStore.setState((state) => ({ message: { ...state.message, "session-retry": (state.message["session-retry"] ?? []).map((message) => message.id === arrives ? { ...message, time: { created: 5 } } : message) } }))
        throw new Error("rejected")
      },
    })).rejects.toThrow("rejected")

    expect(targetStore.getState().message["session-retry"]?.map((message) => message.id)).toEqual([arrives])
    expect(confirmed).toEqual([arrives])
  })

  test("a failed retry keeps a context record whose equivalent echo OpenCode confirmed in place", async () => {
    const arrives = "msg_000000000001Arrives"
    const targetStore = createStore({}, { message: { "session-retry": [] } })
    const childStores = createChildStores([["/target/project", targetStore]])
    const confirmed: string[] = []
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => {
        createOptimisticItem(input.message, [])
        targetStore.setState((state) => ({ message: { ...state.message, [input.sessionID]: [...(state.message[input.sessionID] ?? []), input.message] } }))
      },
      (input) => targetStore.setState((state) => ({ message: { ...state.message, [input.sessionID]: (state.message[input.sessionID] ?? []).filter((message) => message.id !== input.messageID) } })),
      (input) => confirmed.push(input.messageID),
    )

    await expect(optimisticSend({
      sessionId: "session-retry",
      directory: "/target/project",
      content: "Resolve the conflicts",
      context: [{ id: arrives, text: "conflict details" }, { text: "conflict payload" }],
      send: async () => {
        // OpenCode echoes the record unchanged, so the reducer acknowledges the shadow in place.
        const shadow = targetStore.getState().message["session-retry"]?.find((message) => message.id === arrives)
        if (!shadow) throw new Error("the shadow was not added")
        applyDirectoryEvent(targetStore.getState(), { type: "message.updated", properties: { info: { ...shadow } } })
        throw new Error("rejected")
      },
    })).rejects.toThrow("rejected")

    expect(targetStore.getState().message["session-retry"]?.map((message) => message.id)).toEqual([arrives])
    expect(confirmed).toEqual([arrives])
  })

  test("commits the new branch locally and discards its optimistic shadow when sending after a revert", async () => {
    const retainedMessage = { id: "msg_ffffffffffffRetained", role: "user", sessionID: "session-reverted", time: { created: 1 } } as Message
    const revertedMessage = { id: "msg_000000000000Reverted", role: "user", sessionID: "session-reverted", time: { created: 2 } } as Message
    const targetStore = createStore({}, {
      session: [{ id: "session-reverted", revert: { messageID: revertedMessage.id } } as Session],
      message: { "session-reverted": [retainedMessage, revertedMessage] },
      part: { [revertedMessage.id]: [{ id: "part_2", type: "text", text: "old branch" } as Part] },
    })
    const childStores = createChildStores([["/target/project", targetStore]])
    let optimisticMessage: Message | null = null
    const optimisticShadow = new Set([revertedMessage.id])

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => {
        optimisticMessage = input.message
        optimisticShadow.add(input.message.id)
        targetStore.setState((state) => ({
          message: { ...state.message, [input.sessionID]: [...(state.message[input.sessionID] ?? []), input.message] },
          part: { ...state.part, [input.message.id]: input.parts },
        }))
      },
      () => {},
      (input) => optimisticShadow.delete(input.messageID),
    )

    await optimisticSend({
      sessionId: "session-reverted",
      directory: "/target/project",
      content: "new branch",
      send: async () => {},
    })

    expect(targetStore.getState().session[0].revert).toBe(undefined)
    expect(targetStore.getState().message["session-reverted"].map((message) => message.id)).toEqual([
      retainedMessage.id,
      (optimisticMessage as unknown as Message).id,
    ])
    expect(targetStore.getState().part[revertedMessage.id]).toBe(undefined)
    expect(optimisticShadow.has(revertedMessage.id)).toBe(false)
    expect(optimisticShadow.has((optimisticMessage as unknown as Message).id)).toBe(true)
  })

  // A failed send puts the revert back only while the server still has it staged.
  for (const { outcome, commit, serverStaged, restored } of [
    { outcome: "before the commit", commit: "none", serverStaged: true, restored: true },
    { outcome: "after the server committed the revert", commit: "answered", serverStaged: false, restored: false },
    { outcome: "after a lost commit response the server applied", commit: "lost", serverStaged: false, restored: false },
    { outcome: "after a lost commit response the server did not apply", commit: "lost", serverStaged: true, restored: true },
  ] as const) test(`${restored ? "restores" : "keeps dropped"} the reverted branch when sending fails ${outcome}`, async () => {
    const retainedMessage = { id: "msg_ffffffffffffRetained", role: "user", sessionID: "session-reverted", time: { created: 1 } } as Message
    const revertedMessage = { id: "msg_000000000000Reverted", role: "user", sessionID: "session-reverted", time: { created: 2 } } as Message
    const revertedPart = { id: "part_2", type: "text", text: "old branch" } as Part
    const targetStore = createStore({}, {
      session: [{ id: "session-reverted", revert: { messageID: revertedMessage.id } } as Session],
      message: { "session-reverted": [retainedMessage, revertedMessage] },
      part: { [revertedMessage.id]: [revertedPart] },
    })
    const childStores = createChildStores([["/target/project", targetStore]])
    sessionRecords.set("session-reverted", serverStaged ? { ...sessionFixture("session-reverted"), revert: { messageID: revertedMessage.id } } : sessionFixture("session-reverted"))
    if (commit === "lost") commitRevertError = Object.assign(new Error("gateway timeout"), { status: 504 })

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => targetStore.setState((state) => ({
        message: { ...state.message, [input.sessionID]: [...(state.message[input.sessionID] ?? []), input.message] },
        part: { ...state.part, [input.message.id]: input.parts },
      })),
      (input) => targetStore.setState((state) => ({
        message: { ...state.message, [input.sessionID]: (state.message[input.sessionID] ?? []).filter((message) => message.id !== input.messageID) },
        part: Object.fromEntries(Object.entries(state.part).filter(([messageID]) => messageID !== input.messageID)),
      })),
    )

    await expect(optimisticSend({
      sessionId: "session-reverted",
      directory: "/target/project",
      content: "new branch",
      send: async (_messageID, _context, commitRevert) => {
        if (commit !== "none") await commitRevert?.()
        throw new Error("rejected")
      },
    })).rejects.toThrow()

    expect(targetStore.getState().session[0].revert).toEqual(restored ? { messageID: revertedMessage.id } : undefined)
    expect(targetStore.getState().message["session-reverted"]).toEqual(restored ? [retainedMessage, revertedMessage] : [retainedMessage])
    expect(targetStore.getState().part[revertedMessage.id]).toEqual(restored ? [revertedPart] : undefined)
  })

  test("runs appendSubmissions before revert cleanup and optimistic insertion", async () => {
    const revertedMessage = { id: "msg_000000000000Reverted", role: "user", sessionID: "session-reverted", time: { created: 2 } } as Message
    const targetStore = createStore({}, {
      session: [{ id: "session-reverted", revert: { messageID: revertedMessage.id } } as Session],
      message: { "session-reverted": [revertedMessage] },
      part: { [revertedMessage.id]: [{ id: "part_2", type: "text", text: "old branch" } as Part] },
    })
    const childStores = createChildStores([["/target/project", targetStore]])
    const callOrder: string[] = []

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {
        callOrder.push("optimistic-add")
      },
      () => {},
      () => {
        callOrder.push("revert-confirm")
      },
    )

    await optimisticSend({
      sessionId: "session-reverted",
      directory: "/target/project",
      content: "new branch",
      appendSubmissions: () => {
        callOrder.push("append")
      },
      send: async () => {},
    })

    expect(callOrder).toEqual(["append", "revert-confirm", "optimistic-add"])
  })

  test("runs appendSubmissions once for a definite rejection", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    let appendCalls = 0

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      () => {},
    )

    await expect(optimisticSend({
      sessionId: "session-rejected",
      directory: "/target/project",
      content: "hello",
      appendSubmissions: () => {
        appendCalls += 1
      },
      send: async () => { throw new Error("rejected") },
    })).rejects.toThrow("rejected")

    expect(appendCalls).toBe(1)
  })

  test("shows context before the prompt at once and hands the same ids to the send", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    const added: Message[] = []
    const removed: string[] = []
    let sent: { messageID: string; contextIDs: Array<string | undefined> } | null = null

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => {
        added.push(input.message)
      },
      (input) => {
        removed.push(input.messageID)
      },
    )

    const metadata = { openchamberContext: { kind: "chat-quote" as const, quote: "q", text: "t", messageId: "m" } }
    await expect(optimisticSend({
      sessionId: "session-context",
      directory: "/target/project",
      content: "",
      context: [{ text: "first", metadata }, { text: "  " }, { text: "second" }],
      send: async (messageID, context) => {
        sent = { messageID, contextIDs: context.map((item) => item.id) }
        throw new Error("rejected")
      },
    })).rejects.toThrow("rejected")

    // The blank item gets no record, the others come first with the prompt's time.
    expect(added.map((message) => message.role)).toEqual(["synthetic", "synthetic", "user"])
    expect(new Set(added.map((message) => message.time.created)).size).toBe(1)
    expect(added[0]?.metadata).toEqual(metadata)
    const ids = added.map((message) => message.id)
    expect([...ids].sort()).toEqual(ids)
    expect(sent).toEqual({ messageID: ids[2], contextIDs: [ids[0], ids[1]] })
    // A rejected send takes the context records down with the prompt.
    expect(removed).toEqual(ids)
  })

  test("a sent prompt of context alone is admitted and carries the parts OpenCode stores for it", async () => {
    const { projectUserParts } = await import("@/lib/opencode/projection")
    const childStores = createChildStores([["/target/project", createStore({})]])
    const added: Array<{ message: Message; parts: Part[] }> = []
    const admitted: string[] = []

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => { added.push({ message: input.message, parts: input.parts }) },
      () => {},
      undefined,
      (input) => { admitted.push(input.messageID) },
    )

    await optimisticSend({
      sessionId: "session-quotes",
      directory: "/target/project",
      content: "",
      context: [{ text: "quoted" }],
      send: async () => { expect(admitted).toEqual([]) },
    })

    // Once OpenCode answered, the quote and the prompt are its records.
    expect(admitted).toEqual(added.map((item) => item.message.id))
    const prompt = added.find((item) => item.message.role === "user")!
    expect(prompt.parts.map((part) => part.id)).toEqual(
      projectUserParts({ text: "" }, { sessionID: "session-quotes", messageID: prompt.message.id, created: 1 }).map((part) => part.id),
    )
  })

  test("shows the prompt before the knowledge write finishes, and sends only after it", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    const added: Message[] = []
    let sent: { messageID: string; texts: string[] } | null = null
    let finishWrite: () => void = () => {}
    const ready = new Promise<void>((resolve) => { finishWrite = resolve })

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs((input) => { added.push(input.message) }, () => {})

    const sending = optimisticSend({
      sessionId: "session-ready",
      directory: "/target/project",
      content: "hello",
      context: [{ text: "quoted" }],
      ready,
      send: async (messageID, context) => {
        sent = { messageID, texts: context.map((item) => item.text) }
      },
    })
    for (let tick = 0; tick < 50 && !added.some((message) => message.role === "user"); tick += 1) {
      await Promise.resolve()
    }

    // The bubble is on screen while the knowledge is still being written, and
    // nothing has been sent ahead of it.
    expect(added.map((message) => message.role)).toEqual(["synthetic", "user"])
    expect(sent).toBe(null)

    finishWrite()
    await sending
    expect(sent).toEqual({ messageID: added[1].id, texts: ["quoted"] })
  })

  test("keeps a confirmed prompt before an answer received during send recovery", async () => {
    const targetStore = createStore({})
    const sessionId = "session-confirmation-order"
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/target/project", targetStore]]), () => "/target/project")
    setOptimisticRefs(
      ({ message, parts }) => {
        targetStore.setState((state) => ({
          message: { ...state.message, [sessionId]: [...(state.message[sessionId] ?? []), message] },
          part: { ...state.part, [message.id]: parts },
        }))
      },
      () => {},
      () => {},
    )
    let sentID = ""
    await optimisticSend({
      sessionId,
      directory: "/target/project",
      content: "hello",
      send: async (messageID) => {
        sentID = messageID
        sessionMessageRecords.set(sessionId, [{
          info: { id: messageID, role: "user", sessionID: sessionId, time: { created: 1 } },
          parts: [{ id: "confirmed-part", sessionID: sessionId, messageID, type: "text", text: "hello" }],
        }])
        targetStore.setState((state) => ({
          message: { ...state.message, [sessionId]: [
            ...(state.message[sessionId] ?? []),
            { id: "live-answer", role: "assistant", sessionID: sessionId, time: { created: 2 }, agent: "build", providerID: "test", modelID: "test" },
          ] },
        }))
        throw Object.assign(new Error("gateway timeout"), { status: 504 })
      },
    })
    expect(targetStore.getState().message[sessionId]?.map((message) => message.id)).toEqual([sentID, "live-answer"])
    expect(targetStore.getState().message[sessionId]?.[0]?.time.created).toBe(1)
    expect(targetStore.getState().part[sentID]?.[0]?.id).toBe("confirmed-part")
  })

  test("runs appendSubmissions once for an ambiguous confirmation", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    let appendCalls = 0

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      () => {},
      () => {},
    )

    await optimisticSend({
      sessionId: "session-confirmed",
      directory: "/target/project",
      content: "hello",
      appendSubmissions: () => {
        appendCalls += 1
      },
      send: async (messageID) => {
        sessionMessageRecords.set("session-confirmed", [{
          info: { id: messageID, role: "user", sessionID: "session-confirmed", time: { created: 1 } },
          parts: [{ id: "server-part", sessionID: "session-confirmed", messageID, type: "text", text: "hello" }],
        }])
        const error = new Error("Failed to send message (504): gateway timeout") as Error & { status?: number }
        error.status = 504
        throw error
      },
    })

    expect(appendCalls).toBe(1)
  })

  test("does not run appendSubmissions when the runtime changes before dispatch", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    let appendCalls = 0
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://runtime-b.test", runtimeKey: "runtime-b" })

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      () => {},
    )

    await expect(optimisticSend({
      sessionId: "session-race",
      directory: "/target/project",
      runtimeKey: "runtime-a",
      content: "hello",
      appendSubmissions: () => {
        appendCalls += 1
      },
      send: async () => {},
    })).rejects.toThrow("runtime changed")

    expect(appendCalls).toBe(0)
  })

  test("rolls back a captured send when the runtime changes after optimistic insert", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    let optimisticAdd: OptimisticAddCall | null = null
    let optimisticRemove: OptimisticRemoveCall | null = null
    let finalSendCalled = false
    const { getRuntimeKey, switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://runtime-a.test", runtimeKey: "runtime-a" })

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => {
        optimisticAdd = input
      },
      (input) => {
        optimisticRemove = input
      },
    )

    let caught: unknown = null
    try {
      await optimisticSend({
        sessionId: "session-race",
        directory: "/target/project",
        runtimeKey: "runtime-a",
        content: "hello",
        onOptimisticInsert: () => {
          expect(getRuntimeKey()).toBe("runtime-a")
          switchRuntimeEndpoint({ apiBaseUrl: "http://runtime-b.test", runtimeKey: "runtime-b" })
        },
        send: async () => {
          finalSendCalled = true
        },
      })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(Error)
    expect((caught as Error).message).toContain("runtime changed")

    expect(optimisticAdd).not.toBeNull()
    expect(finalSendCalled).toBe(false)
    expect(optimisticRemove).not.toBeNull()
    expect((optimisticRemove as unknown as OptimisticRemoveCall).sessionID).toBe("session-race")
    expect(targetStore.getState().session_status["session-race"]?.type).toBe("idle")
  })

  test("confirms an ambiguous send failure with a recent message refetch", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    let optimisticRemove: OptimisticRemoveCall | null = null
    let optimisticConfirm: OptimisticRemoveCall | null = null
    let sentMessageID = ""

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      (input) => {
        optimisticRemove = input
      },
      (input) => {
        optimisticConfirm = input
      },
    )

    await optimisticSend({
      sessionId: "session-confirmed",
      directory: "/target/project",
      content: "hello",
      send: async (messageID) => {
        sentMessageID = messageID
        sessionMessageRecords.set("session-confirmed", [{
          info: { id: messageID, role: "user", sessionID: "session-confirmed", time: { created: 1 } },
          parts: [{ id: "server-part", sessionID: "session-confirmed", messageID, type: "text", text: "hello" }],
        }])
        const error = new Error("Failed to send message (504): gateway timeout") as Error & { status?: number }
        error.status = 504
        throw error
      },
    })

    expect(optimisticRemove).toBe(null)
    expect((optimisticConfirm as OptimisticRemoveCall | null)?.messageID).toBe(sentMessageID)
    expect(replyCalls.find((call) => call.method === "session.messages")?.params.limit).toBe(30)
    expect(targetStore.getState().message["session-confirmed"]?.[0]?.id).toBe(sentMessageID)
    expect(targetStore.getState().part[sentMessageID]?.[0]?.id).toBe("server-part")
  })

  // Relay tunnel aborts carry no HTTP status and no wording the text-matching
  // heuristic recognizes. Without the transport tag they were classified as
  // definite failures, the accepted prompt was rolled back, and the queue
  // re-sent a message the engine was already answering (#2425).
  test("confirms a tunnel-tagged transport failure that no text heuristic matches", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    let optimisticRemove: OptimisticRemoveCall | null = null
    let optimisticConfirm: OptimisticRemoveCall | null = null
    let sentMessageID = ""

    const { markAmbiguousTransportFailure } = await import("@/lib/relay/transport-error")
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      (input) => {
        optimisticRemove = input
      },
      (input) => {
        optimisticConfirm = input
      },
    )

    await optimisticSend({
      sessionId: "session-tunnel",
      directory: "/target/project",
      content: "hello",
      send: async (messageID) => {
        sentMessageID = messageID
        sessionMessageRecords.set("session-tunnel", [{
          info: { id: messageID, role: "user", sessionID: "session-tunnel", time: { created: 1 } },
          parts: [{ id: "server-part", sessionID: "session-tunnel", messageID, type: "text", text: "hello" }],
        }])
        throw markAmbiguousTransportFailure(new Error("stream aborted by host"))
      },
    })

    expect(optimisticRemove).toBe(null)
    expect((optimisticConfirm as OptimisticRemoveCall | null)?.messageID).toBe(sentMessageID)
    expect(targetStore.getState().message["session-tunnel"]?.[0]?.id).toBe(sentMessageID)
  })

  test("rolls back an ambiguous send failure when recent messages do not contain the sent ID", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    let optimisticRemove: OptimisticRemoveCall | null = null
    let optimisticConfirm: OptimisticRemoveCall | null = null

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      (input) => {
        optimisticRemove = input
      },
      (input) => {
        optimisticConfirm = input
      },
    )

    let caught: unknown = null
    try {
      await optimisticSend({
        sessionId: "session-missing",
        directory: "/target/project",
        content: "hello",
        send: async () => {
          const error = new Error("Failed to send message (504): gateway timeout") as Error & { status?: number }
          error.status = 504
          throw error
        },
      })
    } catch (error) {
      caught = error
    }

    expect(caught).toBeInstanceOf(Error)
    expect((optimisticRemove as OptimisticRemoveCall | null)?.sessionID).toBe("session-missing")
    expect(optimisticConfirm).toBe(null)
    expect(replyCalls.filter((call) => call.method === "session.messages").every((call) => call.params.limit === 30)).toBe(true)
    expect(targetStore.getState().session_status["session-missing"]?.type).toBe("idle")
  })

  test("marks steered optimistic sends pending and preserves active session status on rollback", async () => {
    const targetStore = createStore({}, {
      session_status: {
        "session-busy": { type: "busy" },
        "session-retry": { type: "retry", attempt: 2, message: "rate limited", next: 5000 },
      },
    })
    const childStores = createChildStores([["/target/project", targetStore]])
    const added: OptimisticAddCall[] = []
    const removed: OptimisticRemoveCall[] = []

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => {
        added.push(input)
      },
      (input) => {
        removed.push(input)
      },
    )

    // Steered send marks optimistic user message as pending and keeps busy status when rejected.
    await expect(optimisticSend({
      sessionId: "session-busy",
      directory: "/target/project",
      content: "steer while busy",
      steer: true,
      send: async () => {
        throw new Error("rejected")
      },
    })).rejects.toThrow("rejected")

    expect(added[0]?.message).toMatchObject({ role: "user", pending: true, steer: true })
    expect(removed[0]?.sessionID).toBe("session-busy")
    expect(targetStore.getState().session_status["session-busy"]).toEqual({ type: "busy" })

    // Retry session status is also preserved on rollback.
    await expect(optimisticSend({
      sessionId: "session-retry",
      directory: "/target/project",
      content: "steer while retrying",
      steer: true,
      send: async () => {
        throw new Error("rejected")
      },
    })).rejects.toThrow("rejected")

    expect(targetStore.getState().session_status["session-retry"]).toEqual({
      type: "retry",
      attempt: 2,
      message: "rate limited",
      next: 5000,
    })

    // Ordinary (non-steered) send does not set pending on the optimistic user message.
    await optimisticSend({
      sessionId: "session-idle",
      directory: "/target/project",
      content: "normal prompt",
      send: async () => {},
    })

    const idleMessage = added[2]?.message
    expect(idleMessage?.role).toBe("user")
    expect(idleMessage && "pending" in idleMessage).toBe(false)
  })

  test("preserves busy while a concurrent send is in flight and preserves retry on rollback", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])

    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(() => {}, () => {})

    // 1. Send A starts from idle, Send B steers while A is in flight.
    // When A rejects first, B is still in flight so status stays busy; when B also rejects, idle restores.
    let rejectA!: (error: Error) => void
    let rejectB!: (error: Error) => void
    let markAStarted!: () => void
    let markBStarted!: () => void
    const aStarted = new Promise<void>((resolve) => { markAStarted = resolve })
    const bStarted = new Promise<void>((resolve) => { markBStarted = resolve })
    const sendA = optimisticSend({
      sessionId: "session-both-fail",
      directory: "/target/project",
      content: "first",
      send: () => {
        markAStarted()
        return new Promise<void>((_, reject) => { rejectA = reject })
      },
    })
    await aStarted
    const sendB = optimisticSend({
      sessionId: "session-both-fail",
      directory: "/target/project",
      content: "steered",
      steer: true,
      send: () => {
        markBStarted()
        return new Promise<void>((_, reject) => { rejectB = reject })
      },
    })
    await bStarted

    rejectA(new Error("first failed"))
    await expect(sendA).rejects.toThrow("first failed")
    expect(targetStore.getState().session_status["session-both-fail"]).toEqual({ type: "busy" })

    rejectB(new Error("second failed"))
    await expect(sendB).rejects.toThrow("second failed")
    expect(targetStore.getState().session_status["session-both-fail"]).toEqual({ type: "idle" })

    // 2. Send A starts from idle and succeeds while Send B is in flight; when B rejects, status stays busy.
    let resolveA!: () => void
    let rejectB2!: (error: Error) => void
    let markA2Started!: () => void
    let markB2Started!: () => void
    const a2Started = new Promise<void>((resolve) => { markA2Started = resolve })
    const b2Started = new Promise<void>((resolve) => { markB2Started = resolve })
    const acceptedA = optimisticSend({
      sessionId: "session-one-succeeds",
      directory: "/target/project",
      content: "first",
      send: () => {
        markA2Started()
        return new Promise<void>((resolve) => { resolveA = resolve })
      },
    })
    await a2Started
    const rejectedB = optimisticSend({
      sessionId: "session-one-succeeds",
      directory: "/target/project",
      content: "steered",
      steer: true,
      send: () => {
        markB2Started()
        return new Promise<void>((_, reject) => { rejectB2 = reject })
      },
    })
    await b2Started

    resolveA()
    await acceptedA
    rejectB2(new Error("steer rejected"))
    await expect(rejectedB).rejects.toThrow("steer rejected")
    expect(targetStore.getState().session_status["session-one-succeeds"]).toEqual({ type: "busy" })

    // 3. Send starts from idle, live status moves to retry before rejection -> rollback preserves retry.
    await expect(optimisticSend({
      sessionId: "session-moved-retry",
      directory: "/target/project",
      content: "first",
      send: async () => {
        targetStore.setState({
          session_status: {
            ...targetStore.getState().session_status,
            "session-moved-retry": { type: "retry", attempt: 1, message: "throttled", next: 3000 },
          },
        })
        throw new Error("rejected after retry")
      },
    })).rejects.toThrow("rejected after retry")

    expect(targetStore.getState().session_status["session-moved-retry"]).toEqual({
      type: "retry",
      attempt: 1,
      message: "throttled",
      next: 3000,
    })
  })
})

describe("optimisticSend backgrounded ambiguous confirmation", () => {
  const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, "window")
  const originalDocumentDescriptor = Object.getOwnPropertyDescriptor(globalThis, "document")
  let fakeWindow: EventTarget
  let fakeDocument: EventTarget & { visibilityState: "visible" | "hidden" }

  const setVisibility = (state: "visible" | "hidden") => {
    fakeDocument.visibilityState = state
    fakeDocument.dispatchEvent(new Event("visibilitychange"))
  }

  const flushMicrotasks = async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve()
  }

  beforeEach(() => {
    replyCalls.length = 0
    commitRevertError = null
    cursorMessagePages = null
    afterMessagePageRead = null
    messageReadGate = null
    sessionMessageRead = null
    sessionMessageRecords.clear()
    setConfigConnected(true)
    switchRuntimeEndpoint({ apiBaseUrl: "http://session-actions.test", runtimeKey: "default-runtime" })
    fakeWindow = new EventTarget()
    fakeDocument = Object.assign(new EventTarget(), { visibilityState: "visible" as const })
    Object.defineProperty(globalThis, "window", { configurable: true, writable: true, value: fakeWindow })
    Object.defineProperty(globalThis, "document", { configurable: true, writable: true, value: fakeDocument })
  })

  afterEach(() => {
    cursorMessagePages = null
    afterMessagePageRead = null
    messageReadGate = null
    sessionMessageRead = null
    sessionMessageRecords.clear()
    setConfigConnected(true)
    switchRuntimeEndpoint({ apiBaseUrl: "http://session-actions.test", runtimeKey: "default-runtime" })
    if (originalWindowDescriptor) Object.defineProperty(globalThis, "window", originalWindowDescriptor)
    else Reflect.deleteProperty(globalThis, "window")
    if (originalDocumentDescriptor) Object.defineProperty(globalThis, "document", originalDocumentDescriptor)
    else Reflect.deleteProperty(globalThis, "document")
  })

  test("waits for foreground visibilitychange and stream reconnect before confirming an admitted message", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    const removed: OptimisticRemoveCall[] = []
    const confirmed: OptimisticRemoveCall[] = []
    let sentMessageID = ""

    const { markAmbiguousTransportFailure } = await import("@/lib/relay/transport-error")
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      (input) => { removed.push(input) },
      (input) => { confirmed.push(input) },
    )

    let settled = false
    const sending = optimisticSend({
      sessionId: "session-bg-admitted",
      directory: "/target/project",
      content: "hello from ios",
      send: async (messageID) => {
        sentMessageID = messageID
        setVisibility("hidden")
        throw markAmbiguousTransportFailure(new DOMException("The operation was aborted", "AbortError"))
      },
    }).finally(() => { settled = true })

    await flushMicrotasks()
    expect(settled).toBe(false)
    expect(removed).toHaveLength(0)
    expect(replyCalls.filter((call) => call.method === "session.messages")).toHaveLength(0)

    sessionMessageRecords.set("session-bg-admitted", [{
      info: { id: sentMessageID, role: "user", sessionID: "session-bg-admitted", time: { created: 1 } },
      parts: [{ id: "part-admitted", sessionID: "session-bg-admitted", messageID: sentMessageID, type: "text", text: "hello from ios" }],
    }])

    setConfigConnected(false)
    setVisibility("visible")
    await flushMicrotasks()
    expect(settled).toBe(false)
    expect(replyCalls.filter((call) => call.method === "session.messages")).toHaveLength(0)

    setConfigConnected(true)
    await sending

    expect(removed).toHaveLength(0)
    expect(confirmed[0]?.messageID).toBe(sentMessageID)
    expect(targetStore.getState().message["session-bg-admitted"]?.[0]?.id).toBe(sentMessageID)
    expect(targetStore.getState().part[sentMessageID]?.[0]?.id).toBe("part-admitted")
    expect(replyCalls.filter((call) => call.method === "session.messages")).toHaveLength(1)
  })

  test("resumes backgrounded confirmation on openchamber:system-resume even if visibilityState lags as hidden", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    const removed: OptimisticRemoveCall[] = []
    const confirmed: OptimisticRemoveCall[] = []
    let sentMessageID = ""

    const { markAmbiguousTransportFailure } = await import("@/lib/relay/transport-error")
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      (input) => { removed.push(input) },
      (input) => { confirmed.push(input) },
    )

    const sending = optimisticSend({
      sessionId: "session-bg-system-resume",
      directory: "/target/project",
      content: "hello native resume",
      send: async (messageID) => {
        sentMessageID = messageID
        setVisibility("hidden")
        setConfigConnected(false)
        throw markAmbiguousTransportFailure(new TypeError("Load failed"))
      },
    })

    await flushMicrotasks()
    expect(replyCalls.filter((call) => call.method === "session.messages")).toHaveLength(0)

    sessionMessageRecords.set("session-bg-system-resume", [{
      info: { id: sentMessageID, role: "user", sessionID: "session-bg-system-resume", time: { created: 1 } },
      parts: [{ id: "part-resume", sessionID: "session-bg-system-resume", messageID: sentMessageID, type: "text", text: "hello native resume" }],
    }])

    fakeWindow.dispatchEvent(new Event("openchamber:system-resume"))
    setConfigConnected(true)
    await sending

    expect(removed).toHaveLength(0)
    expect(confirmed[0]?.messageID).toBe(sentMessageID)
    expect(targetStore.getState().message["session-bg-system-resume"]?.[0]?.id).toBe(sentMessageID)
  })

  test("settles a finished turn when the app left and returned before the request failed", async () => {
    const store = createStore({})
    const { markAmbiguousTransportFailure } = await import("@/lib/relay/transport-error")
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/target/project", store]]), () => "/target/project")
    setOptimisticRefs(() => {}, () => {}, () => {})
    activeStatusSnapshot = {}

    await optimisticSend({
      sessionId: "session-bg-returned",
      directory: "/target/project",
      content: "answered while away",
      send: async (messageID) => {
        setVisibility("hidden")
        setVisibility("visible")
        sessionMessageRecords.set("session-bg-returned", [{
          info: { id: messageID, role: "user", sessionID: "session-bg-returned", time: { created: 1 } },
          parts: [],
        }])
        throw markAmbiguousTransportFailure(new TypeError("Load failed"))
      },
    })
    await flushMicrotasks()

    expect(store.getState().session_status["session-bg-returned"]?.type).toBe("idle")
  })

  test("rolls back and rethrows after foreground return when the backgrounded prompt never reached the server", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    const removed: OptimisticRemoveCall[] = []
    const confirmed: OptimisticRemoveCall[] = []
    let sentMessageID = ""

    const { markAmbiguousTransportFailure, isAmbiguousTransportFailure } = await import("@/lib/relay/transport-error")
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      (input) => { removed.push(input) },
      (input) => { confirmed.push(input) },
    )

    let settled = false
    const sending = optimisticSend({
      sessionId: "session-bg-missing",
      directory: "/target/project",
      content: "never delivered",
      send: async (messageID) => {
        sentMessageID = messageID
        setVisibility("hidden")
        throw markAmbiguousTransportFailure(new DOMException("The operation was aborted", "AbortError"))
      },
    }).then(() => null, (error: Error) => {
      settled = true
      return error
    })

    await flushMicrotasks()
    expect(settled).toBe(false)
    expect(removed).toHaveLength(0)
    expect(replyCalls.filter((call) => call.method === "session.messages")).toHaveLength(0)

    setVisibility("visible")
    const caught = await sending

    expect(caught).toBeInstanceOf(Error)
    expect(isAmbiguousTransportFailure(caught)).toBe(true)
    expect(removed[0]?.messageID).toBe(sentMessageID)
    expect(confirmed).toHaveLength(0)
    expect(targetStore.getState().session_status["session-bg-missing"]?.type).toBe("idle")
    expect(replyCalls.filter((call) => call.method === "session.messages")).toHaveLength(3)
  })

  test("cancels backgrounded confirmation immediately when the runtime changes", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    const removed: OptimisticRemoveCall[] = []

    const { markAmbiguousTransportFailure } = await import("@/lib/relay/transport-error")
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      () => {},
      (input) => { removed.push(input) },
    )

    switchRuntimeEndpoint({ apiBaseUrl: "http://runtime-a.test", runtimeKey: "runtime-a" })
    const sending = optimisticSend({
      runtimeKey: "runtime-a",
      sessionId: "session-bg-runtime-switch",
      directory: "/target/project",
      content: "switch while away",
      send: async () => {
        setVisibility("hidden")
        setConfigConnected(false)
        throw markAmbiguousTransportFailure(new DOMException("aborted", "AbortError"))
      },
    }).then(() => null, (error: Error) => error)

    await flushMicrotasks()
    switchRuntimeEndpoint({ apiBaseUrl: "http://runtime-b.test", runtimeKey: "runtime-b" })
    const caught = await sending

    expect(caught).toBeInstanceOf(Error)
    expect(removed[0]?.sessionID).toBe("session-bg-runtime-switch")
    expect(replyCalls.filter((call) => call.method === "session.messages")).toHaveLength(0)
  })

  test("drops stale optimistic shadow, refreshes tail, and reconciles idle status when an admitted prompt is older than the 30-record tail", async () => {
    const targetStore = createStore({})
    const childStores = createChildStores([["/target/project", targetStore]])
    const removed: OptimisticRemoveCall[] = []
    const confirmed: OptimisticRemoveCall[] = []
    let sentMessageID = ""
    refreshStarted = false
    activeStatusSnapshot = {}

    const { markAmbiguousTransportFailure } = await import("@/lib/relay/transport-error")
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(childStores, () => "/target/project")
    setOptimisticRefs(
      (input) => {
        createOptimisticItem(input.message, input.parts)
        const current = targetStore.getState().message[input.sessionID] ?? []
        targetStore.setState({ message: { ...targetStore.getState().message, [input.sessionID]: [...current, input.message] } })
      },
      (input) => {
        removed.push(input)
        const current = targetStore.getState().message[input.sessionID] ?? []
        targetStore.setState({
          message: {
            ...targetStore.getState().message,
            [input.sessionID]: current.filter((row) => row.id !== input.messageID),
          },
        })
      },
      (input) => { confirmed.push(input) },
    )

    const sending = optimisticSend({
      sessionId: "session-bg-older-tail",
      directory: "/target/project",
      content: "older than tail",
      send: async (messageID) => {
        sentMessageID = messageID
        setVisibility("hidden")
        setConfigConnected(false)
        throw markAmbiguousTransportFailure(new DOMException("aborted", "AbortError"))
      },
    })

    await flushMicrotasks()
    const newerRecords = Array.from({ length: 30 }, (_, index) => ({
      info: {
        id: `msg_newer_${index}`,
        role: "assistant" as const,
        sessionID: "session-bg-older-tail",
        time: { created: 100 + index },
        agent: "build",
        providerID: "test",
        modelID: "test",
      },
      parts: [],
    }))
    // Simulate a reconnect tail replace that placed newer records ahead of the trailing optimistic shadow.
    targetStore.setState({
      message: {
        ...targetStore.getState().message,
        "session-bg-older-tail": [
          ...newerRecords.map((record) => record.info),
          ...(targetStore.getState().message["session-bg-older-tail"] ?? []),
        ],
      },
    })
    sessionMessageRecords.set("session-bg-older-tail", newerRecords)
    sessionMessageRead = (_sessionID, messageID) => ({
      info: { id: messageID, role: "user", sessionID: "session-bg-older-tail", time: { created: 1 } },
      parts: [{ id: "part-older", sessionID: "session-bg-older-tail", messageID, type: "text", text: "older than tail" }],
    })

    setVisibility("visible")
    setConfigConnected(true)
    await sending
    await flushMicrotasks()

    expect(confirmed).toHaveLength(0)
    expect(removed[0]?.messageID).toBe(sentMessageID)
    expect(refreshStarted).toBe(true)
    expect(targetStore.getState().message["session-bg-older-tail"]?.some((row) => row.id === sentMessageID)).toBe(false)
    expect(targetStore.getState().session_status["session-bg-older-tail"]?.type).toBe("idle")
  })

  test("keeps prompt and context rows the stream already echoed when the sent prompt is older than the tail and the refresh fails", async () => {
    const sessionID = "session-bg-echoed"
    const directory = "/target/echoed"
    const store = createStore({})
    const removed: string[] = []
    const confirmed: string[] = []
    const { markAmbiguousTransportFailure } = await import("@/lib/relay/transport-error")
    const { optimisticSend, setActionRefs, setOptimisticRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[directory, store]]), () => directory)
    setOptimisticRefs(
      ({ message, parts }) => {
        createOptimisticItem(message, parts)
        const state = store.getState()
        store.setState({
          message: { ...state.message, [sessionID]: [...(state.message[sessionID] ?? []), message] },
          part: { ...state.part, [message.id]: parts },
        })
      },
      ({ messageID }) => {
        removed.push(messageID)
        const state = store.getState()
        store.setState({ message: { ...state.message, [sessionID]: (state.message[sessionID] ?? []).filter((row) => row.id !== messageID) } })
      },
      ({ messageID }) => { confirmed.push(messageID) },
    )
    sessionMessageRecords.set(sessionID, Array.from({ length: 30 }, (_, index) => ({
      info: { id: `msg_later_${index}`, role: "user" as const, sessionID, time: { created: 100 + index } },
      parts: [],
    })))
    sessionMessageRead = (_sessionID, messageID) => ({
      info: { id: messageID, role: "user", sessionID, time: { created: 1 } },
      parts: [],
    })
    // The loader reports a failed refresh through its snapshot, so the transcript gets nothing back.
    refreshStarted = false
    let sentID = ""

    await optimisticSend({
      sessionId: sessionID,
      directory,
      content: "echoed prompt",
      context: [{ id: "msg_context_echoed", text: "echoed" }, { id: "msg_context_local", text: "local" }],
      send: async (messageID) => {
        sentID = messageID
        const state = store.getState()
        const echoed = new Set([messageID, "msg_context_echoed"])
        store.setState({ message: {
          ...state.message,
          [sessionID]: (state.message[sessionID] ?? []).map((row) => echoed.has(row.id) ? { ...row } : row),
        } })
        throw markAmbiguousTransportFailure(new TypeError("Load failed"))
      },
    })

    expect(refreshStarted).toBe(true)
    expect(removed).toEqual(["msg_context_local"])
    expect(confirmed).toEqual(["msg_context_echoed", sentID])
    expect(store.getState().message[sessionID]?.map((row) => row.id)).toEqual(["msg_context_echoed", sentID])
    expect(store.getState().part[sentID]?.[0]).toMatchObject({ type: "text", text: "echoed prompt" })
  })
})

describe("respondToPermission passes directory", () => {
  beforeEach(() => {
    replyCalls.length = 0
    permissionReplyError = null
    sessionRecords.clear()
    fetchedSessionRecords.clear()
    globalActiveSessions = []
    globalArchivedSessions.length = 0
    directoryStateOverride = null
    sessionRecords.set("session-a", sessionFixture("session-a"))
  })
  afterEach(() => {
    sessionRecords.clear()
    fetchedSessionRecords.clear()
  })

  test("passes directory from child store when permission is found", async () => {
    const permission: PermissionRequest = {
      id: "perm-1",
      sessionID: "session-a",
      action: "bash",
      resources: [],
      metadata: {},
    }

    const store = createStore({ "session-a": [permission] })
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await respondToPermission("session-a", "perm-1", "once")

    expect(replyCalls.length).toBe(1)
    expect(replyCalls[0].params.requestID).toBe("perm-1")
    expect(replyCalls[0].params.reply).toBe("once")
    expect(replyCalls[0].params.directory).toBe("/test/project")
  })

  test("passes directory from session mapping when permission not in store", async () => {
    const childStores = createChildStores([])

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    // The server's record names no directory, so the guess stands.
    // SAFETY: the reply reads only the record's id and directory fields.
    fetchedSessionRecords.set("session-b", { id: "session-b" } as Session)
    await respondToPermission("session-b", "perm-2", "always")

    const replies = replyCalls.filter((call) => call.method === "permission.reply")
    expect(replies).toHaveLength(1)
    expect(replies[0].params.requestID).toBe("perm-2")
    expect(replies[0].params.reply).toBe("always")
    expect(replies[0].params.directory).toBe("/other/project")
  })

  test("passes directory from current directory as last resort", async () => {
    const childStores = createChildStores([])

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/fallback/dir")

    // SAFETY: the reply reads only the record's id and directory fields.
    fetchedSessionRecords.set("unknown-session", { id: "unknown-session" } as Session)
    await respondToPermission("unknown-session", "perm-3", "reject")

    const replies = replyCalls.filter((call) => call.method === "permission.reply")
    expect(replies).toHaveLength(1)
    expect(replies[0].params.requestID).toBe("perm-3")
    expect(replies[0].params.reply).toBe("reject")
    expect(replies[0].params.directory).toBe("/fallback/dir")
  })

  test("uses an explicit event directory before incomplete local routing state", async () => {
    const childStores = createChildStores([])

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/stale/current")

    await respondToPermission("unknown-session", "perm-event", "once", "/event/project")

    expect(replyCalls.filter((call) => call.method === "permission.reply").map((call) => call.params.directory)).toContain("/event/project")
    expect(replyCalls[0].params.directory).toBe("/event/project")
  })

  test("passes a rejection reason and leaves it out when blank", async () => {
    const permission: PermissionRequest = {
      id: "perm-reason",
      sessionID: "session-a",
      action: "bash",
      resources: [],
      metadata: {},
    }
    const store = createStore({ "session-a": [permission] })

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await respondToPermission("session-a", "perm-reason", "reject", undefined, "  use ./docs instead  ")
    await respondToPermission("session-a", "perm-reason", "reject", undefined, "   ")

    const replies = replyCalls.filter((call) => call.method === "permission.reply")
    expect(replies.map((call) => call.params.message)).toEqual(["use ./docs instead", undefined])
  })

  test("a worktree permission whose record no store holds is answered on the record's own directory (#6555)", async () => {
    const permission = buildPermission("perm-wt", "session-wt")
    const store = createStore({ "session-wt": [permission] })
    fetchedSessionRecords.set("session-wt", { ...sessionFixture("session-wt"), directory: "/test/project/wt" })

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await respondToPermission("session-wt", "perm-wt", "once")

    expect(replyCalls.filter((call) => call.method === "permission.reply").map((call) => call.params.directory)).toEqual(["/test/project/wt"])
  })

  test("a failed record read sends nothing and keeps the permission pending (#6555)", async () => {
    const permission = buildPermission("perm-unread", "session-unread")
    const store = createStore({ "session-unread": [permission] })

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await expect(respondToPermission("session-unread", "perm-unread", "once")).rejects.toThrow()

    expect(replyCalls.filter((call) => call.method === "permission.reply")).toHaveLength(0)
    expect(store.getState().permission["session-unread"]).toEqual([permission])
  })
})

describe("forkFromMessage composer restore", () => {
  const sourceSession: Session = {
    id: "session-a",
    projectID: "project-a",
    directory: "/test/project",
    title: "Source session",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }
  const forkedSession: Session = { ...sourceSession, id: "session-fork", title: "Forked session" }
  const textPart: Part = {
    id: "part-text",
    sessionID: sourceSession.id,
    messageID: "message-fork",
    type: "text",
    text: "Replay this prompt",
  }
  const filePart: Part = {
    id: "part-file",
    sessionID: sourceSession.id,
    messageID: "message-fork",
    type: "file",
    url: "data:image/png;base64,aW1hZ2U=",
    mime: "image/png",
    filename: "screenshot.png",
  }
  const restoredFile = { url: filePart.url, mimeType: filePart.mime, filename: filePart.filename }

  beforeEach(() => {
    replyCalls.length = 0
    selectedSessions.length = 0
    runtimeKey = "fork-runtime"
    sessionForkResult = forkedSession
    sessionForkError = null
    beforeSessionForkResolve = null
    inputState.pendingComposerRestore = null
    inputState.pendingInputText = "Keep the source draft"
    inputState.pendingInputMode = "append"
    inputState.attachedFiles = [{
      id: "source-attachment",
      file: new File(["source"], "source.txt", { type: "text/plain" }),
      dataUrl: "data:text/plain;base64,c291cmNl",
      mimeType: "text/plain",
      filename: "source.txt",
      size: 6,
      source: "local",
    }]
  })

  for (const directory of ["/test/project", "/canonical/project"]) {
    test(`stages the replay for the returned session in ${directory} without changing the source composer`, async () => {
      sessionForkResult = { ...forkedSession, directory }
      const source = createStore({}, {
        session: [sourceSession],
        part: { "message-fork": [textPart, filePart] },
      })
      const sourceInput = { ...inputState }
      const { forkFromMessage, setActionRefs } = await import("./session-actions")
      setActionRefs(createChildStores([[sourceSession.directory, source]]), () => "/other/project")

      await forkFromMessage(sourceSession.id, "message-fork")

      expect(replyCalls).toEqual([{
        method: "session.fork",
        params: { sessionID: sourceSession.id, messageID: "message-fork", directory: sourceSession.directory },
      }])
      expect(inputState.pendingComposerRestore).toEqual({
        target: { runtimeKey: "fork-runtime", directory, sessionId: forkedSession.id },
        text: "Replay this prompt",
        files: [restoredFile],
      })
      expect(inputState.pendingInputText).toBe(sourceInput.pendingInputText)
      expect(inputState.pendingInputMode).toBe(sourceInput.pendingInputMode)
      expect(inputState.attachedFiles).toBe(sourceInput.attachedFiles)
      expect(inputState.attachedFiles).toHaveLength(1)
      expect(selectedSessions).toEqual([{ sessionId: forkedSession.id, directoryHint: directory }])
      expect(source.getState().session).toEqual([sourceSession, sessionForkResult])
    })
  }

  test("forks before the message's context carriers so the fork does not repeat them", async () => {
    const carrier = { id: "message-ctx", sessionID: sourceSession.id, role: "synthetic", time: { created: 1 } } as Message
    const target = { id: "message-fork", sessionID: sourceSession.id, role: "user", time: { created: 2 } } as Message
    const source = createStore({}, {
      session: [sourceSession],
      message: { [sourceSession.id]: [carrier, target] },
      part: { "message-fork": [textPart] },
    })
    const { forkFromMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await forkFromMessage(sourceSession.id, "message-fork")

    expect(replyCalls.find((call) => call.method === "session.fork")?.params.messageID).toBe("message-ctx")
  })

  test("uses the returned project worktree when the fork has no directory", async () => {
    const forkWithProject: Session & { project: { worktree: string } } = {
      ...forkedSession, directory: "", project: { worktree: "/canonical/worktree" },
    }
    sessionForkResult = forkWithProject
    const source = createStore({}, { session: [sourceSession], part: { "message-fork": [textPart] } })
    const { forkFromMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await forkFromMessage(sourceSession.id, "message-fork")

    expect(inputState.pendingComposerRestore?.target.directory).toBe("/canonical/worktree")
    expect(selectedSessions).toEqual([{ sessionId: forkedSession.id, directoryHint: "/canonical/worktree" }])
  })

  test("stages a file-only prompt with empty text without replacing source attachments", async () => {
    const source = createStore({}, {
      session: [sourceSession],
      part: { "message-fork": [filePart] },
    })
    const sourceInput = { ...inputState }
    const { forkFromMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await forkFromMessage(sourceSession.id, "message-fork")

    expect(inputState.pendingComposerRestore).toEqual({
      target: { runtimeKey: "fork-runtime", directory: sourceSession.directory, sessionId: forkedSession.id },
      text: "",
      files: [restoredFile],
    })
    expect(inputState.pendingInputText).toBe(sourceInput.pendingInputText)
    expect(inputState.attachedFiles).toBe(sourceInput.attachedFiles)
    expect(selectedSessions).toEqual([{ sessionId: forkedSession.id, directoryHint: sourceSession.directory }])
  })

  test("leaves input, selection, and sessions unchanged when the fork fails", async () => {
    sessionForkError = new Error("fork failed")
    const source = createStore({}, {
      session: [sourceSession],
      part: { "message-fork": [textPart, filePart] },
    })
    const sourceState = source.getState()
    const sourceInput = { ...inputState }
    const { forkFromMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await expect(forkFromMessage(sourceSession.id, "message-fork")).rejects.toThrow("fork failed")

    expect(inputState).toEqual(sourceInput)
    expect(inputState.attachedFiles).toBe(sourceInput.attachedFiles)
    expect(selectedSessions).toEqual([])
    expect(source.getState()).toBe(sourceState)
  })

  test("does not select, mutate, or stage a fork resolved after the runtime changes", async () => {
    beforeSessionForkResolve = () => { runtimeKey = "other-runtime" }
    const source = createStore({}, {
      session: [sourceSession],
      part: { "message-fork": [textPart, filePart] },
    })
    const sourceState = source.getState()
    const sourceInput = { ...inputState }
    const { forkFromMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await forkFromMessage(sourceSession.id, "message-fork")

    expect(replyCalls).toEqual([{
      method: "session.fork",
      params: { sessionID: sourceSession.id, messageID: "message-fork", directory: sourceSession.directory },
    }])
    expect(runtimeKey).toBe("other-runtime")
    expect(inputState).toEqual(sourceInput)
    expect(inputState.attachedFiles).toBe(sourceInput.attachedFiles)
    expect(selectedSessions).toEqual([])
    expect(source.getState()).toBe(sourceState)
  })
})

describe("forkAfterMessage", () => {
  const sourceSession: Session = {
    id: "session-a",
    projectID: "project-a",
    directory: "/test/project",
    title: "Source session",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }
  const forkedSession: Session = { ...sourceSession, id: "session-fork", title: "Forked session" }
  // SAFETY: forkAfterMessage reads only id and role; the rest of the message shape is irrelevant here.
  const message = (id: string, role: "user" | "assistant" | "compaction") => ({ id, role, sessionID: sourceSession.id, time: { created: 1 } }) as Message
  const transcript = [
    message("msg-user-1", "user"),
    message("msg-answer-1", "assistant"),
    message("msg-user-2", "user"),
    message("msg-answer-2", "assistant"),
  ]

  beforeEach(() => {
    replyCalls.length = 0
    selectedSessions.length = 0
    runtimeKey = "fork-runtime"
    sessionForkResult = forkedSession
    sessionForkError = null
    beforeSessionForkResolve = null
    inputState.pendingComposerRestore = null
  })

  test("cuts before the next user message so the fork keeps the answer", async () => {
    const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: transcript } })
    const { forkAfterMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await forkAfterMessage(sourceSession.id, "msg-answer-1")

    expect(replyCalls).toEqual([{
      method: "session.fork",
      params: { sessionID: sourceSession.id, messageID: "msg-user-2", directory: sourceSession.directory },
    }])
    expect(selectedSessions).toEqual([{ sessionId: forkedSession.id, directoryHint: sourceSession.directory }])
    expect(source.getState().session).toEqual([sourceSession, forkedSession])
    expect(inputState.pendingComposerRestore).toBeNull()
  })

  for (const entrypoint of ["forkAfterMessage", "forkFromLastCompletedTurn"] as const) {
    test(`${entrypoint} retries a missing cut without copying a later turn`, async () => {
      const messages = [
        message("msg-user-1", "user"),
        { ...message("msg-answer-1", "assistant"), time: { created: 1, completed: 2 }, finish: "stop" },
        message("msg-user-2", "user"),
      ] as Message[]
      const source = createStore({}, {
        session: [sourceSession], message: { [sourceSession.id]: messages },
        session_status: { [sourceSession.id]: { type: "busy" } },
      })
      const actions = await import("./session-actions")
      actions.setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)
      sessionForkError = notFound("Message")
      let attempts = 0
      beforeSessionForkResolve = () => {
        attempts += 1
        if (attempts === 1) messages.push(message("msg-answer-2", "assistant"))
        else sessionForkError = null
      }

      if (entrypoint === "forkAfterMessage") await actions.forkAfterMessage(sourceSession.id, "msg-answer-1")
      else await actions.forkFromLastCompletedTurn(sourceSession.id)

      expect(replyCalls.filter((call) => call.method === "session.fork").map((call) => call.params.messageID))
        .toEqual(["msg-user-2", "msg-user-2"])
      expect(selectedSessions).toEqual([{ sessionId: forkedSession.id, directoryHint: sourceSession.directory }])
    })

    for (const outcome of ["a 404", "a fork"] as const) {
      test(`${entrypoint} neither retries nor opens after switching away and back while the fork returns ${outcome}`, async () => {
        // SAFETY: the fork lookup reads only id, role, completion time and finish from these records.
        const messages = [
          message("msg-user-1", "user"),
          { ...message("msg-answer-1", "assistant"), time: { created: 1, completed: 2 }, finish: "stop" },
          message("msg-user-2", "user"),
        ] as Message[]
        const source = createStore({}, {
          session: [sourceSession], message: { [sourceSession.id]: messages },
          session_status: { [sourceSession.id]: { type: "busy" } },
        })
        const actions = await import("./session-actions")
        actions.setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)
        if (outcome === "a 404") sessionForkError = notFound("Message")
        beforeSessionForkResolve = () => {
          switchRuntimeEndpoint({ apiBaseUrl: "http://other-runtime.test", runtimeKey: "other-runtime" })
          switchRuntimeEndpoint({ apiBaseUrl: "http://fork-runtime.test", runtimeKey: "fork-runtime" })
        }

        await (entrypoint === "forkAfterMessage"
          ? actions.forkAfterMessage(sourceSession.id, "msg-answer-1")
          : actions.forkFromLastCompletedTurn(sourceSession.id)).catch(() => null)

        expect(replyCalls.filter((call) => call.method === "session.fork")).toHaveLength(1)
        expect(selectedSessions).toEqual([])
        expect(source.getState().session).toEqual([sourceSession])
      })
    }

    test(`${entrypoint} leaves the source open after two 404s`, async () => {
      const messages = [
        message("msg-user-1", "user"),
        { ...message("msg-answer-1", "assistant"), time: { created: 1, completed: 2 }, finish: "stop" },
        message("msg-user-2", "user"),
      ] as Message[]
      const source = createStore({}, {
        session: [sourceSession], message: { [sourceSession.id]: messages },
        session_status: { [sourceSession.id]: { type: "busy" } },
      })
      const actions = await import("./session-actions")
      actions.setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)
      sessionForkError = notFound("Message")

      const result = entrypoint === "forkAfterMessage"
        ? actions.forkAfterMessage(sourceSession.id, "msg-answer-1")
        : actions.forkFromLastCompletedTurn(sourceSession.id)
      await expect(result).rejects.toThrow("MessageNotFoundError")
      expect(replyCalls.filter((call) => call.method === "session.fork").map((call) => call.params.messageID))
        .toEqual(["msg-user-2", "msg-user-2"])
      expect(selectedSessions).toEqual([])
      expect(source.getState().session).toEqual([sourceSession])
    })
  }

  test("does not retry the cut on another runtime", async () => {
    const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: transcript } })
    const { forkAfterMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)
    sessionForkError = notFound("Message")
    beforeSessionForkResolve = () => { runtimeKey = "another-runtime" }

    await expect(forkAfterMessage(sourceSession.id, "msg-answer-1")).rejects.toThrow("runtime changed")
    expect(replyCalls.filter((call) => call.method === "session.fork")).toHaveLength(1)
    expect(selectedSessions).toEqual([])
  })

  test("leaves a compaction that followed the answer out of the fork", async () => {
    const compacted = [...transcript.slice(0, 2), message("msg-compaction", "compaction"), ...transcript.slice(2)]
    const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: compacted } })
    const { forkAfterMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await forkAfterMessage(sourceSession.id, "msg-answer-1")

    expect(replyCalls).toEqual([{
      method: "session.fork",
      params: { sessionID: sourceSession.id, messageID: "msg-compaction", directory: sourceSession.directory },
    }])
  })

  test("opens a fork with inherited pins only after the pin repair", async () => {
    const pins = [{ id: "msg-user-1", createdAt: 1, role: "user", sessionID: sourceSession.id }]
    sessionForkResult = { ...forkedSession, metadata: { openchamber: { context_obligatory_messages: pins } } }
    const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: transcript } })
    const { forkAfterMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)
    let releaseRead = () => {}
    messageReadGate = new Promise<void>((resolve) => { releaseRead = resolve })
    try {
      const forking = forkAfterMessage(sourceSession.id, "msg-answer-1")
      while (!replyCalls.some((call) => call.method === "session.messages")) await Promise.resolve()
      expect(selectedSessions).toEqual([])
      releaseRead()
      await forking
      expect(selectedSessions).toEqual([{ sessionId: forkedSession.id, directoryHint: sourceSession.directory }])
    } finally {
      messageReadGate = null
    }
  })

  test("does not repeat a pin edit on a runtime chosen while it was pending", async () => {
    sessionRecords.set(sourceSession.id, { ...sourceSession, metadata: {} })
    const previousResponse = archiveBatchResponse
    beforeArchiveRouteResolve = () => {
      runtimeKey = "another-runtime"
      archiveBatchResponse = { status: 200, body: { conflict: true, metadata: {} } }
    }
    openchamberRouteRequests.length = 0
    try {
      const { setContextObligatoryMessage } = await import("./session-actions")
      expect(await setContextObligatoryMessage(sourceSession.id, sourceSession.directory, { id: "mine", createdAt: 2, role: "user" }, true)).toBeNull()
      expect(openchamberRouteRequests).toHaveLength(1)
    } finally {
      beforeArchiveRouteResolve = null
      archiveBatchResponse = previousResponse
      sessionRecords.delete(sourceSession.id)
    }
  })

  test("retries a pin edit against the record a concurrent edit left", async () => {
    const concurrent = { openchamber: { context_obligatory_messages: [{ id: "other", createdAt: 1, role: "user", sessionID: sourceSession.id }] } }
    sessionRecords.set(sourceSession.id, { ...sourceSession, metadata: {} })
    const previousResponse = archiveBatchResponse
    let calls = 0
    beforeArchiveRouteResolve = (path) => {
      if (!path.endsWith("/metadata/compare-and-set")) return
      calls += 1
      archiveBatchResponse = { status: 200, body: calls === 1 ? { conflict: true, metadata: concurrent } : { conflict: false, metadata: {} } }
    }
    openchamberRouteRequests.length = 0
    try {
      const { setContextObligatoryMessage } = await import("./session-actions")
      await setContextObligatoryMessage(sourceSession.id, sourceSession.directory, { id: "mine", createdAt: 2, role: "user" }, true)
      const requests = openchamberRouteRequests.filter((entry) => entry.path.endsWith("/metadata/compare-and-set"))
      expect(requests).toHaveLength(2)
      expect(requests[1]?.body).toMatchObject({ expected: concurrent, patch: { openchamber: { context_obligatory_messages: [
        { id: "other", createdAt: 1, role: "user", sessionID: sourceSession.id },
        { id: "mine", createdAt: 2, role: "user", sessionID: sourceSession.id },
      ] } } })
    } finally {
      beforeArchiveRouteResolve = null
      archiveBatchResponse = previousResponse
      sessionRecords.delete(sourceSession.id)
    }
  })

  test("pins through the plain route on a server without the conditional one", async () => {
    sessionRecords.set(sourceSession.id, { ...sourceSession, metadata: {} })
    const previousResponse = archiveBatchResponse
    beforeArchiveRouteResolve = (path) => {
      archiveBatchResponse = path.endsWith("/compare-and-set")
        ? { status: 404, body: { error: "not found" } }
        : { status: 200, body: { metadata: {} } }
    }
    openchamberRouteRequests.length = 0
    try {
      const { setContextObligatoryMessage } = await import("./session-actions")
      await setContextObligatoryMessage(sourceSession.id, sourceSession.directory, { id: "mine", createdAt: 2, role: "user" }, true)
      expect(openchamberRouteRequests.map((entry) => entry.path)).toEqual([
        `/api/openchamber/sessions/${sourceSession.id}/metadata/compare-and-set`,
        `/api/openchamber/sessions/${sourceSession.id}/metadata`,
      ])
    } finally {
      beforeArchiveRouteResolve = null
      archiveBatchResponse = previousResponse
      sessionRecords.delete(sourceSession.id)
    }
  })

  test("never repairs fork pins through the plain route", async () => {
    sessionRecords.set(sourceSession.id, { ...sourceSession, metadata: {} })
    const previousResponse = archiveBatchResponse
    archiveBatchResponse = { status: 404, body: { error: "not found" } }
    openchamberRouteRequests.length = 0
    try {
      const { patchSessionMetadata } = await import("./session-actions")
      await expect(patchSessionMetadata(sourceSession.id, sourceSession.directory, () => ({ pinned: true }), undefined, "required")).rejects.toThrow()
      expect(openchamberRouteRequests.map((entry) => entry.path)).toEqual([
        `/api/openchamber/sessions/${sourceSession.id}/metadata/compare-and-set`,
      ])
    } finally {
      archiveBatchResponse = previousResponse
      sessionRecords.delete(sourceSession.id)
    }
  })

  test("keeps every other metadata edit on the plain route", async () => {
    sessionRecords.set(sourceSession.id, { ...sourceSession, metadata: {} })
    const previousResponse = archiveBatchResponse
    archiveBatchResponse = { status: 200, body: { metadata: { pinned: true } } }
    openchamberRouteRequests.length = 0
    try {
      const { patchSessionMetadata } = await import("./session-actions")
      await patchSessionMetadata(sourceSession.id, sourceSession.directory, () => ({ pinned: true }))
      expect(openchamberRouteRequests.map((entry) => entry.path)).toEqual([`/api/openchamber/sessions/${sourceSession.id}/metadata`])
      expect(openchamberRouteRequests[0]?.body).toEqual({ patch: { pinned: true } })
    } finally {
      archiveBatchResponse = previousResponse
      sessionRecords.delete(sourceSession.id)
    }
  })

  test("leaves a workflow report that followed the answer out of the fork", async () => {
    const workflowReport: Message = {
      id: "msg-workflow-report",
      role: "synthetic",
      sessionID: sourceSession.id,
      time: { created: 1 },
      metadata: { source: "openchamber-workflow", runId: "run-1", name: "Review", state: "completed" },
      text: "<openchamber-workflow>\nreview done\n</openchamber-workflow>",
    }
    const messages = [...transcript.slice(0, 2), workflowReport, ...transcript.slice(2)]
    const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: messages } })
    const { forkAfterMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await forkAfterMessage(sourceSession.id, "msg-answer-1")

    expect(replyCalls).toEqual([{
      method: "session.fork",
      params: { sessionID: sourceSession.id, messageID: workflowReport.id, directory: sourceSession.directory },
    }])
  })

  test("copies the whole transcript when the answer is the last message", async () => {
    const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: transcript } })
    const { forkAfterMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await forkAfterMessage(sourceSession.id, "msg-answer-2")

    expect(replyCalls).toEqual([{
      method: "session.fork",
      params: { sessionID: sourceSession.id, messageID: undefined, directory: sourceSession.directory },
    }])
  })

  test("refuses to fork from a message that is not loaded", async () => {
    const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: transcript } })
    const { forkAfterMessage, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)

    await expect(forkAfterMessage(sourceSession.id, "msg-missing")).rejects.toThrow("Fork source message is not loaded")
    expect(replyCalls).toEqual([])
    expect(selectedSessions).toEqual([])
  })

  for (const enabled of [false, true]) {
    for (const forkPoint of ["answer", "prompt"] as const) {
      test(`persists the source permission choice in VS Code (${enabled}, ${forkPoint})`, async () => {
        const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
        const { usePermissionStore } = await import("@/stores/permissionStore")
        usePermissionStore.getState().reset()
        Object.defineProperty(globalThis, "window", { configurable: true, value: { __VSCODE_CONFIG__: {} } })
        permissionPolicy.clear()
        permissionPolicy.set(sourceSession.id, enabled)
        permissionPolicyRevision = 0
        sessionRecords.set(sourceSession.id, sourceSession)
        const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: transcript } })
        try {
          const { forkAfterMessage, forkFromMessage, setActionRefs } = await import("./session-actions")
          setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)
          if (forkPoint === "answer") await forkAfterMessage(sourceSession.id, "msg-answer-2")
          else await forkFromMessage(sourceSession.id, "msg-user-2")
          expect(permissionPolicy.get(forkedSession.id)).toBe(enabled)
          expect(usePermissionStore.getState().getSessionMode(forkedSession.id)).toBe(enabled ? "auto" : "ask")
        } finally {
          if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow)
          else Reflect.deleteProperty(globalThis, "window")
          usePermissionStore.getState().reset()
          sessionRecords.delete(sourceSession.id)
        }
      })
    }
  }

  for (const forkPoint of ["answer", "prompt"] as const) {
    for (const outcome of ["runtime-switch", "read-failure", "write-failure", "write-failure-after-switch"] as const) {
      test(`retains the VS Code fork and repairs metadata after ${outcome} (${forkPoint})`, async () => {
        const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window")
        const { usePermissionStore } = await import("@/stores/permissionStore")
        usePermissionStore.getState().reset()
        Object.defineProperty(globalThis, "window", { configurable: true, value: { __VSCODE_CONFIG__: {} } })
        permissionPolicy.clear()
        permissionPolicy.set(sourceSession.id, true)
        permissionPolicyRevision = 0
        sessionRecords.set(sourceSession.id, sourceSession)
        const inheritedFork: Session = {
          ...forkedSession,
          metadata: { openchamber: {
            kind: "scheduled",
            btwSessionID: "source-btw",
            reviewSessionID: "source-review",
            goal: { id: "goal-1", objective: "fallback", objectiveFile: true, status: "active" },
          } },
        }
        sessionForkResult = inheritedFork
        sessionRecords.set(forkedSession.id, inheritedFork)
        goalObjectives.set(sourceSession.id, "fork objective")
        const repairedMetadata = { openchamber: {
          goal: { id: "goal-1", objective: "fallback", objectiveFile: true, status: "paused", statusReason: "paused in fork" },
        } }
        const previousArchiveResponse = archiveBatchResponse
        archiveBatchResponse = { status: 200, body: { metadata: repairedMetadata } }
        openchamberRouteRequests.length = 0
        beforeArchiveRouteResolve = (path) => {
          if (!path.startsWith("/api/permission-auto-accept")) return
          if (outcome === "runtime-switch") runtimeKey = "another-runtime"
          else if (outcome === "read-failure" || path.includes("/sessions/")) {
            if (outcome === "write-failure-after-switch") runtimeKey = "another-runtime"
            throw new Error("policy unavailable")
          }
        }
        const source = createStore({}, { session: [sourceSession], message: { [sourceSession.id]: transcript } })
        try {
          const { forkAfterMessage, forkFromMessage, setActionRefs } = await import("./session-actions")
          setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)
          const switched = outcome === "runtime-switch" || outcome === "write-failure-after-switch"
          if (forkPoint === "answer") {
            expect(await forkAfterMessage(sourceSession.id, "msg-answer-2")).toBe(switched ? null : inheritedFork)
          } else {
            await forkFromMessage(sourceSession.id, "msg-user-2")
          }
          expect(permissionPolicy.get(forkedSession.id)).toBeUndefined()
          expect(usePermissionStore.getState().getSessionMode(forkedSession.id)).toBe("ask")
          // The fork opens after inheritance, so a server switch meanwhile keeps the new server's view.
          expect(selectedSessions).toEqual(switched ? [] : [{ sessionId: forkedSession.id, directoryHint: sourceSession.directory }])
          const metadataRequest = openchamberRouteRequests.find((entry) => entry.path.endsWith(`/${forkedSession.id}/metadata`))
          const objectiveRequests = openchamberRouteRequests.filter((entry) => entry.path.startsWith("/api/goals/objective/"))
          if (outcome === "runtime-switch" || outcome === "write-failure-after-switch") {
            expect(metadataRequest).toBeUndefined()
            expect(objectiveRequests).toEqual([])
            expect(source.getState().session).toEqual([sourceSession, inheritedFork])
          } else {
            expect(metadataRequest?.body).toEqual({ patch: { openchamber: {
              kind: null, btwSessionID: null, reviewSessionID: null,
              goal: { status: "paused", statusReason: "paused in fork" },
            } } })
            expect(objectiveRequests).toEqual([
              { path: `/api/goals/objective/${sourceSession.id}`, body: {} },
              { path: `/api/goals/objective/${forkedSession.id}`, body: { content: "fork objective" } },
            ])
            expect(goalObjectives.get(forkedSession.id)).toBe("fork objective")
            expect(source.getState().session[1]?.metadata).toEqual(repairedMetadata)
          }
        } finally {
          if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow)
          else Reflect.deleteProperty(globalThis, "window")
          beforeArchiveRouteResolve = null
          runtimeKey = "fork-runtime"
          usePermissionStore.getState().reset()
          sessionRecords.delete(sourceSession.id)
          sessionRecords.delete(forkedSession.id)
          archiveBatchResponse = previousArchiveResponse
          goalObjectives.clear()
        }
      })
    }
  }
})

describe("forkFromLastCompletedTurn", () => {
  const sourceSession: Session = {
    id: "session-a",
    projectID: "project-a",
    directory: "/test/project",
    title: "Source session",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }
  const user = (id: string): UserMessage => ({ id, role: "user", sessionID: sourceSession.id, time: { created: 1 } })
  const assistant = (id: string, completed?: number, finish?: AssistantMessage["finish"]): AssistantMessage => ({
    id, role: "assistant", sessionID: sourceSession.id, agent: "build", providerID: "fixture", modelID: "repro",
    time: { created: 1, completed }, finish,
  })
  const runningPrompt = user("u2")
  const toolStep = assistant("a2-step", 3, "tool-calls")
  const liveStep = assistant("a2-live")
  const activeTurn = [runningPrompt, toolStep, liveStep]
  const page = (messages: (Message | MessagePage["items"][number])[], next?: string): MessagePage => ({
    items: messages.map((item) => "info" in item ? item : { info: item, parts: [] }), cursor: { next },
  })
  const ended: Message = { id: "idle-a1", role: "idle", sessionID: sourceSession.id, time: { created: 2 }, outcome: "succeeded" }
  const lengthLimited = { ...assistant("a1", 3, "length"), time: { created: 1, streamed: 2, completed: 3 } }
  const outputLimitNote: Message = {
    id: "continue-after-limit", sessionID: sourceSession.id, role: "synthetic", time: { created: 3 },
    text: "Your last response hit the output token limit (stop reason: length). Do not apologize, recap, or repeat yourself. Break the remaining work into smaller pieces.",
  }
  const limitTool = { ...buildToolPart("glob", sourceSession.id, "completed", "a2-limit"), tool: "glob" }

  async function setupFork(messages: Message[], status: "busy" | "idle" = "busy") {
    const source = createStore({}, {
      session: [sourceSession],
      message: { [sourceSession.id]: messages },
      session_status: { [sourceSession.id]: { type: status } },
    })
    const { forkFromLastCompletedTurn, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([[sourceSession.directory, source]]), () => sourceSession.directory)
    return { source, fork: () => forkFromLastCompletedTurn(sourceSession.id) }
  }

  beforeEach(() => {
    replyCalls.length = 0
    selectedSessions.length = 0
    runtimeKey = "fork-runtime"
    sessionForkResult = { ...sourceSession, id: "session-fork" }
    sessionForkError = null
    beforeSessionForkResolve = null
  })

  afterEach(() => {
    cursorMessagePages = null
    sessionMessageRead = null
    afterMessagePageRead = null
  })

  test("skips a running turn, including its already completed steps", async () => {
    const { fork } = await setupFork([user("u1"), assistant("a1", 2), runningPrompt, assistant("a2-step", 3), liveStep])

    await fork()

    expect(replyCalls).toEqual([{
      method: "session.fork",
      params: { sessionID: sourceSession.id, messageID: "u2", directory: sourceSession.directory },
    }])
  })

  for (const [window, local] of [["trimmed", activeTurn], ["evicted", activeTurn.slice(1)]] as const) {
    test(`forks before the running turn when the old answer is outside the ${window} window`, async () => {
      const context: Message = { id: "context-for-u2", sessionID: sourceSession.id, role: "synthetic", text: "Context for the running prompt", time: { created: 1 } }
      cursorMessagePages = [
        page([liveStep, toolStep], "1"),
        page([runningPrompt], "2"),
        page([context, assistant("a1", 2, "stop"), user("u1")]),
      ]
      const { fork, source } = await setupFork(local)
      const loadedIDs = source.getState().message[sourceSession.id].map(({ id }) => id)

      expect(await fork()).toEqual(sessionForkResult)

      expect(replyCalls.filter((call) => call.method === "session.fork")).toEqual([{
        method: "session.fork",
        params: { sessionID: sourceSession.id, messageID: "context-for-u2", directory: sourceSession.directory },
      }])
      expect(selectedSessions).toEqual([{ sessionId: "session-fork", directoryHint: sourceSession.directory }])
      expect(source.getState().message[sourceSession.id].map(({ id }) => id)).toEqual(loadedIDs)
    })
  }

  for (const continuation of ["output-limit note", "reworded note", "local tool result", "compaction without a note"] as const) {
    test(`leaves the length-limited step in the running turn after a ${continuation}`, async () => {
      const lateSteer = user("u3")
      const compaction: Message = { id: "auto-compact", role: "compaction", sessionID: sourceSession.id, time: { created: 3 }, reason: "auto", status: "completed", summary: "Running context" }
      const note = continuation === "output-limit note" ? [outputLimitNote]
        : continuation === "reworded note" ? [{ ...outputLimitNote, text: "The reply was cut at the output limit; continue in smaller steps." }]
        : []
      cursorMessagePages = [
        page([liveStep, lateSteer, compaction], "1"),
        page([
          ...note,
          { info: { ...lengthLimited, id: "a2-limit" }, parts: continuation === "local tool result" ? [limitTool] : [] },
          runningPrompt, ended, assistant("a1", 2, "stop"), user("u1"),
        ]),
      ]
      const { fork } = await setupFork([lateSteer, liveStep])

      await fork()

      expect(replyCalls.find(({ method }) => method === "session.fork")?.params.messageID).toBe("u2")
    })
  }

  test("keeps a length-limited answer if the server confirms its turn ended", async () => {
    const earlier = [user("u0"), assistant("a0", 1, "stop"), user("u1")]
    cursorMessagePages = [page([liveStep, toolStep, runningPrompt], "1"), page([ended, outputLimitNote, lengthLimited, ...[...earlier].reverse()])]
    const { fork } = await setupFork([...earlier, lengthLimited, ...activeTurn])

    await fork()

    expect(replyCalls[0]?.method).toBe("session.messages")
    expect(replyCalls.find(({ method }) => method === "session.fork")?.params.messageID).toBe("u2")
  })

  for (const { version, reply } of [
    { version: "migrated OpenCode 1.x", reply: assistant("a1", 2, "length") },
    { version: "OpenCode 2.0.2", reply: lengthLimited },
    { version: "OpenCode 2.0.2 with a provider tool", reply: { info: lengthLimited, parts: [{ ...limitTool, messageID: "a1", executed: true }] } },
  ]) {
    test(`keeps the length-limited answer from ${version} without idle records`, async () => {
      cursorMessagePages = [page([liveStep, toolStep, runningPrompt], "1"), page([reply, user("u1")])]
      const { fork } = await setupFork(activeTurn)

      await fork()

      expect(replyCalls.find(({ method }) => method === "session.fork")?.params.messageID).toBe("u2")
    })
  }

  for (const [change, laterPages, before] of [
    ["a prompt from another client", [page([liveStep, toolStep, runningPrompt, { id: "context-for-u2", sessionID: sourceSession.id, role: "synthetic", text: "Context", time: { created: 2 } }, ended, assistant("a1", 2, "stop"), user("u1")])], "context-for-u2"],
    ["a revert of the read's newest record", [page([assistant("a1", 2, "stop"), user("u1")])], null],
  ] as const) {
    test(`keeps the idle snapshot after ${change} lands while the history read is held`, async () => {
      cursorMessagePages = [page([ended, assistant("a1", 2, "stop"), user("u1")])]
      afterMessagePageRead = () => {
        afterMessagePageRead = null
        cursorMessagePages = [...laterPages]
      }
      const { fork } = await setupFork([], "idle")

      const result = fork()

      if (before) {
        expect(await result).toEqual(sessionForkResult)
        expect(replyCalls.find(({ method }) => method === "session.fork")?.params.messageID).toBe(before)
      } else {
        await expect(result).rejects.toThrow("Session history changed")
        expect(replyCalls.some(({ method }) => method === "session.fork")).toBe(false)
      }
    })
  }

  test("leaves out a turn another client started before the idle snapshot's history read", async () => {
    cursorMessagePages = [page([toolStep, runningPrompt, ended, assistant("a1", 2, "stop"), user("u1")])]
    const { fork } = await setupFork([], "idle")

    expect(await fork()).toEqual(sessionForkResult)

    expect(replyCalls.find(({ method }) => method === "session.fork")?.params.messageID).toBe("u2")
  })

  const failedCompaction: Message = { id: "failed-compaction", role: "compaction", sessionID: sourceSession.id, time: { created: 3 }, reason: "auto", status: "failed", summary: "" }
  for (const [name, remainder, before] of [
    ["copies the idle transcript whole", [assistant("a1", 2, "stop")], undefined],
    ["keeps a settled step when auto-compaction stopped the idle turn", [assistant("a1", 2, "tool-calls"), failedCompaction], "failed-compaction"],
  ] as const) {
    test(name, async () => {
      const { fork } = await setupFork([user("u1"), ...remainder], "idle")

      await fork()

      expect(replyCalls).toEqual([{
        method: "session.fork",
        params: { sessionID: sourceSession.id, messageID: before, directory: sourceSession.directory },
      }])
    })
  }

  test("refuses when no turn has finished", async () => {
    cursorMessagePages = [page([liveStep, toolStep], "1"), page([runningPrompt], "2"), page([])]
    sessionMessageRead = (_sessionId, id) => {
      if (id !== "u2") throw notFound("Message")
      return { info: runningPrompt, parts: [] }
    }
    const { NothingToForkError } = await import("./session-actions")
    const { fork } = await setupFork(activeTurn)

    await expect(fork()).rejects.toThrow(NothingToForkError)
    expect(replyCalls.map(({ method, params }) => [method, params.cursor ?? params.messageID])).toEqual([
      ["session.messages", undefined], ["session.messages", "1"], ["session.messages", "2"], ["session.message", "u2"],
    ])
    expect(selectedSessions).toEqual([])
  })

  for (const [failure, olderPage, error] of [
    ["rejects", new Error("message read failed"), "message read failed"],
    ["repeats its cursor", page([runningPrompt], "1"), "Session history pagination made no progress"],
    ["is empty with more history promised", page([], "2"), "Session history pagination made no progress"],
    ["looks terminal after its cursor anchor was deleted", page([]), "MessageNotFoundError"],
  ] as const) {
    test(`reports a history error when an older page ${failure}`, async () => {
      cursorMessagePages = [page([liveStep, toolStep], "1"), olderPage]
      const { fork } = await setupFork(activeTurn)

      await expect(fork()).rejects.toThrow(error)
      expect(replyCalls.some((call) => call.method === "session.fork")).toBe(false)
      expect(selectedSessions).toEqual([])
    })
  }

  for (const [outcome, firstPage] of [
    ["returns a page", page([liveStep, toolStep], "1")],
    ["rejects", new Error("message read failed")],
  ] as const) {
    test(`stops quietly after switching away and back even if the old read ${outcome}`, async () => {
      cursorMessagePages = [firstPage, page([runningPrompt, assistant("a1", 2, "stop")])]
      const { fork } = await setupFork(activeTurn)
      let release = () => {}
      messageReadGate = new Promise<void>((resolve) => { release = resolve })
      try {
        const result = fork()
        switchRuntimeEndpoint({ apiBaseUrl: "http://other-runtime.test", runtimeKey: "other-runtime" })
        switchRuntimeEndpoint({ apiBaseUrl: "http://fork-runtime.test", runtimeKey: "fork-runtime" })
        release()
        expect(await result).toBeNull()
        expect(replyCalls.map((call) => call.method)).toEqual(["session.messages"])
        expect(selectedSessions).toEqual([])
      } finally {
        messageReadGate = null
      }
    })
  }

  const subagentReport: Message = {
    id: "msg-subagent-report",
    role: "synthetic",
    sessionID: sourceSession.id,
    time: { created: 1 },
    metadata: { source: "subagent", childID: "child-1", state: "completed" },
    text: "<subagent>\nchild done\n</subagent>",
  }
  const compactionOpener: Message = {
    id: "msg-compaction-opener",
    role: "compaction",
    sessionID: sourceSession.id,
    time: { created: 1 },
    reason: "manual", status: "completed", summary: "Earlier context",
  }
  const shellOpener: Message = {
    id: "msg-shell-opener",
    role: "shell",
    sessionID: sourceSession.id,
    time: { created: 1 },
    shellID: "shell-1", command: "pwd", status: "running",
  }
  const shellCompletion: Message = {
    id: "msg-shell-completion",
    role: "synthetic",
    sessionID: sourceSession.id,
    time: { created: 1 },
    metadata: { source: "shell", shellID: "shell-1", state: "completed" },
    text: "<shell>\ndone\n</shell>",
  }

  for (const [name, tail, before] of [
    // OpenCode 2 opens turns without a user prompt too; the lookup must not
    // treat those openers as part of the finished turn before them.
    ["cuts at a background subagent report that opens a turn", [subagentReport], "msg-subagent-report"],
    ["cuts at a background command result that opens a turn", [shellCompletion], "msg-shell-completion"],
    ["cuts at a compaction that opens a turn", [compactionOpener], "msg-compaction-opener"],
    ["cuts at a shell run that opens a turn", [shellOpener], "msg-shell-opener"],
    // OpenCode steers these into a turn that is still running: they arrive right
    // after a step that ended on tool calls, so they do not open a new turn.
    ["leaves a report steered into the running turn in the parent", [runningPrompt, toolStep, subagentReport], "u2"],
    ["leaves a mid-turn compaction in the parent", [runningPrompt, toolStep, compactionOpener], "u2"],
    ["leaves a prompt steered into the running turn in the parent", [runningPrompt, toolStep, user("u3")], "u2"],
  ] as const) {
    test(name, async () => {
      const { fork } = await setupFork([user("u1"), assistant("a1", 2), ...tail, liveStep])

      await fork()

      expect(replyCalls).toEqual([{
        method: "session.fork",
        params: { sessionID: sourceSession.id, messageID: before, directory: sourceSession.directory },
      }])
    })
  }
})

describe("revertToMessage passes session directory", () => {
  beforeEach(() => {
    replyCalls.length = 0
    sessionMessageRecords.clear()
    sessionRecords.clear()
    failingRevertSessionIds.clear()
    lostStageResponseSessionIds.clear()
    sessionReadErrorOnce = null
    conversationOnlyRewindSupport = true
    serverCapabilities.invalidate()
    stageRevertGate = null
    stageRevertGates.clear()
    messageReadGate = null
    refreshGate = null
    refreshStarted = false
    sessionReadGate = null
    gatedSessionReadStarted = false
    commitRevertCalls = 0
    commitRevertGate = null
    Object.assign(inputState, {
      pendingInputText: "previous draft",
      pendingInputMode: "replace",
      pendingInputTarget: null,
      pendingSessionRestores: new Map(),
      attachedFiles: [],
    })
  })

  const operations = ["checkout", "remove", "link in one plan", "link across plans", "no collision"] as const
  for (const operation of operations) {
    test(`checks every session before a snapshot restore: ${operation}`, () => checkSnapshotRestore(operation))
  }

  async function checkSnapshotRestore(operation: typeof operations[number]) {
    const root = await fsPromises.realpath(await fsPromises.mkdtemp(nodePath.join(os.tmpdir(), "openchamber-revert-")))
    try {
      const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim()
      git("init", "-q")
      const tracked = nodePath.join(root, "tracked.txt")
      const exportsPath = nodePath.join(root, "exports")
      await fsPromises.writeFile(tracked, "snapshot version")
      await fsPromises.writeFile(exportsPath, "snapshot export file")
      git("add", "tracked.txt", "exports")
      const snapshotWithExport = git("write-tree")
      git("rm", "--cached", "-f", "exports")
      const snapshotWithoutExport = git("write-tree")
      await fsPromises.unlink(exportsPath)
      await fsPromises.mkdir(exportsPath)
      await fsPromises.writeFile(nodePath.join(root, ".gitignore"), "exports/\n")
      await fsPromises.writeFile(nodePath.join(root, "exports/report.csv"), "user export")
      await fsPromises.writeFile(tracked, "current edit")
      const parent = { ...sessionFixture("parent"), directory: root }
      const child = { ...sessionFixture("child"), parentID: parent.id, directory: root }
      const subfolder = nodePath.join(root, "app")
      await fsPromises.mkdir(subfolder)
      const peer = { ...sessionFixture("peer"), parentID: parent.id, directory: subfolder }
      const prompt = (sessionID: string): Message => ({ id: `${sessionID}-prompt`, sessionID, role: "user", time: { created: 2 } })
      const store = createStore({}, { session: [parent, child, peer], message: { [parent.id]: [prompt(parent.id)] } })
      for (const session of [parent, child, peer]) {
        sessionRecords.set(session.id, session)
        sessionMessageRecords.set(session.id, [{ info: prompt(session.id), parts: [] }])
      }
      restorePaths.set(child.id, ["tracked.txt"])
      // One plan wants to check out a file at exports, the other wants to
      // remove that path. The current directory blocks both operations.
      if (operation === "checkout") restorePaths.set(parent.id, ["exports"])
      if (operation === "remove") restorePaths.set(peer.id, ["exports"])
      if (operation === "link in one plan") restorePaths.set(child.id, ["tracked.txt", "alias", "alias/report.csv"])
      if (operation === "link across plans") {
        restorePaths.set(child.id, ["tracked.txt", "alias"])
        restorePaths.set(peer.id, ["alias/report.csv"])
      }
      restoreWorkspaceFiles = async (sessionId) => {
        if (sessionId === child.id) git("checkout", snapshotWithoutExport, "--", "tracked.txt")
        if (operation === "checkout" && sessionId === parent.id) git("checkout", snapshotWithExport, "--", "exports")
        if (operation === "remove" && sessionId === peer.id) await fsPromises.rm(exportsPath, { recursive: true })
      }
      const { setActionRefs, revertToMessage } = await import("./session-actions")
      setActionRefs(createChildStores([[root, store]]), () => root)

      const reverting = revertToMessage(parent.id, prompt(parent.id).id)
      if (operation === "no collision") {
        await reverting
        expect(await fsPromises.readFile(tracked, "utf8")).toBe("snapshot version")
      } else {
        const error = operation.startsWith("link") ? "an overlapping restore path could introduce a link" : "Cannot restore exports"
        await expect(reverting).rejects.toThrow(error)
        expect(replyCalls.filter((call) => call.method === "session.revert.stage")).toEqual([])
        expect(await fsPromises.readFile(tracked, "utf8")).toBe("current edit")
      }
      expect(await fsPromises.readFile(nodePath.join(root, "exports/report.csv"), "utf8")).toBe("user export")
    } finally {
      restorePaths.clear()
      restoreWorkspaceFiles = undefined
      await fsPromises.rm(root, { recursive: true, force: true })
    }
  }

  test("waits for the pending revert before sending a new prompt", async () => {
    const session = sessionFixture("session-a")
    sessionRecords.set(session.id, session)
    const message: Message = { id: "msg_2", sessionID: session.id, role: "user", time: { created: 2 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseStage = () => {}
    stageRevertGate = new Promise<void>((resolve) => { releaseStage = resolve })

    const reverting = revertToMessage(session.id, message.id)
    while (!replyCalls.some((call) => call.method === "session.revert.stage")) await Promise.resolve()
    let sent = false
    const sending = optimisticSend({
      sessionId: session.id,
      directory: "/test/project",
      content: "new branch",
      send: async () => { sent = true },
    })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const sentBeforeStage = sent
    releaseStage()
    await Promise.all([reverting, sending])
    expect(sentBeforeStage).toBe(false)
    expect(sent).toBe(true)
  })

  for (const [support, message] of [
    [false, "cannot guarantee a conversation-only rewind"],
    [undefined, "Could not determine whether conversation-only rewind is available"],
  ] as const) {
    test(`${support === false ? "refuses" : "holds"} conversation-only rewind before mutation when server support is ${support === false ? "absent" : "unknown"}`, async () => {
      const session = sessionFixture("conversation-capability")
      const prompt: Message = { id: "prompt", sessionID: session.id, role: "user", time: { created: 2 } }
      const store = createStore({}, { session: [session], message: { [session.id]: [prompt] } })
      sessionRecords.set(session.id, session)
      const { setActionRefs, revertToMessage } = await import("./session-actions")
      setActionRefs(createChildStores([[session.directory, store]]), () => session.directory)
      conversationOnlyRewindSupport = support
      openchamberRouteRequests.length = 0

      await expect(revertToMessage(session.id, prompt.id, { files: false })).rejects.toThrow(message)
      expect(openchamberRouteRequests.filter(({ path }) => path.includes("/revert/conversation-only"))).toEqual([])
      expect(replyCalls.filter(({ method }) => method === "session.revert.stage")).toEqual([])
    })
  }

  for (const stagedIn of [null, "child", "grandchild"] as const) {
    test(stagedIn ? `rewinds only the parent and leaves ${stagedIn}'s staged file rewind untouched` : "rewinds only the parent and leaves descendants untouched", async () => {
      const directory = await fsPromises.mkdtemp(nodePath.join(os.tmpdir(), "conversation-rewind-"))
      const files = ["tracked.txt", "untracked.txt", "ignored.txt"]
      const bytes = Buffer.from([0, 1, 13, 10, 255])
      const path = (file: string) => nodePath.join(directory, file)
      try {
        execFileSync("git", ["init", "-q"], { cwd: directory })
        await fsPromises.writeFile(path(".gitignore"), "ignored.txt\n")
        for (const file of files) await fsPromises.writeFile(path(file), bytes)
        execFileSync("git", ["add", "tracked.txt"], { cwd: directory })
        const existingRevert = { messageID: "old-cut", snapshot: "original", files: [{ file: "tracked.txt", patch: "", additions: 0, deletions: 1, status: "modified" as const }] }
        const sessions = ["parent", "child", "grandchild"].map((id, index, ids) => {
          const session = { ...sessionFixture(id), directory, parentID: ids[index - 1] }
          return id === stagedIn ? { ...session, revert: existingRevert } : session
        })
        const prompt = (sessionID: string): Message => ({ id: `${sessionID}-prompt`, sessionID, role: "user", time: { created: 2 } })
        const store = createStore({}, { session: sessions, message: { parent: [prompt("parent")] } })
        for (const session of sessions) {
          sessionRecords.set(session.id, session)
          sessionMessageRecords.set(session.id, [{ info: prompt(session.id), parts: [] }])
        }
        const { setActionRefs, revertToMessage, clearStagedRevert } = await import("./session-actions")
        setActionRefs(createChildStores([[directory, store]]), () => directory)
        openchamberRouteRequests.length = 0
        restoreWorkspaceFiles = async () => { await fsPromises.writeFile(path("tracked.txt"), "overwritten by file rewind") }

        await revertToMessage("parent", "parent-prompt", { files: false })
        expect(sessionRecords.get("parent")?.revert).toEqual({ messageID: "parent-prompt", partID: "openchamber:conversation-revert:v1", files: [] })
        expect(sessionRecords.get("child")).toEqual(sessions[1])
        expect(sessionRecords.get("grandchild")).toEqual(sessions[2])
        expect(openchamberRouteRequests.filter(({ path }) => path.includes("/revert/") || path.startsWith("/api/fs/reverted-folders")))
          .toEqual([{ path: "/api/session/parent/revert/conversation-only", body: { messageID: "parent-prompt" } }])
        expect(replyCalls.filter(({ method }) => method === "session.revert.stage")).toEqual([])
        for (const file of files) expect(await fsPromises.readFile(path(file))).toEqual(bytes)

        openchamberRouteRequests.length = 0
        await clearStagedRevert("parent")
        expect(sessionRecords.get("parent")?.revert).toBeUndefined()
        expect(sessionRecords.get("child")).toEqual(sessions[1])
        expect(sessionRecords.get("grandchild")).toEqual(sessions[2])
        expect(openchamberRouteRequests.filter(({ path }) => path.includes("/revert/") || path.startsWith("/api/fs/reverted-folders")))
          .toEqual([{ path: "/api/session/parent/revert/conversation-only", body: { messageID: "parent-prompt", clear: true } }])
        for (const file of files) expect(await fsPromises.readFile(path(file))).toEqual(bytes)
      } finally {
        restoreWorkspaceFiles = undefined
        await fsPromises.rm(directory, { recursive: true, force: true })
      }
    })
  }

  for (const busy of ["parent", "child"] as const) {
    test(busy === "child" ? "conversation-only rewind leaves a running subagent running" : "refuses conversation-only rewind while the selected session is running", async () => {
      const parent = sessionFixture("parent")
      const child: Session = { ...sessionFixture("child"), parentID: parent.id }
      const prompt = (sessionID: string): Message => ({ id: `${sessionID}-prompt`, sessionID, role: "user", time: { created: 2 } })
      const store = createStore({}, { session: [parent, child], message: { parent: [prompt("parent")] }, session_status: { [busy]: { type: "busy" } } })
      for (const session of [parent, child]) {
        sessionRecords.set(session.id, session)
        sessionMessageRecords.set(session.id, [{ info: prompt(session.id), parts: [] }])
      }
      const { setActionRefs, revertToMessage } = await import("./session-actions")
      setActionRefs(createChildStores([[parent.directory, store]]), () => parent.directory)

      const result = revertToMessage("parent", "parent-prompt", { files: false })
      if (busy === "parent") await expect(result).rejects.toThrow("Cannot rewind while a session is active")
      else await result
      expect(sessionRecords.get("parent")?.revert?.messageID).toBe(busy === "child" ? "parent-prompt" : undefined)
      expect(sessionRecords.get("child")).toEqual(child)
      expect(replyCalls.filter(({ method }) => method === "session.abort")).toEqual([])
      expect(store.getState().session_status[busy]).toEqual({ type: "busy" })
    })
  }

  test("refuses conversation-only rewind without changes when the parent has a staged file rewind", async () => {
    const directory = await fsPromises.mkdtemp(nodePath.join(os.tmpdir(), "conversation-rewind-"))
    const files = ["tracked.txt", "untracked.txt", "ignored.txt"]
    const bytes = Buffer.from([0, 1, 13, 10, 255])
    const path = (file: string) => nodePath.join(directory, file)
    try {
      execFileSync("git", ["init", "-q"], { cwd: directory })
      await fsPromises.writeFile(path(".gitignore"), "ignored.txt\n")
      for (const file of files) await fsPromises.writeFile(path(file), bytes)
      execFileSync("git", ["add", "tracked.txt"], { cwd: directory })
      const existingRevert = { messageID: "old-cut", snapshot: "original", files: [{ file: "tracked.txt", patch: "", additions: 0, deletions: 1, status: "modified" as const }] }
      const sessions = ["parent", "child", "grandchild"].map((id, index, ids) => {
        const session = { ...sessionFixture(id), directory, parentID: ids[index - 1] }
        return id === "parent" ? { ...session, revert: existingRevert } : session
      })
      const prompt = (sessionID: string): Message => ({ id: `${sessionID}-prompt`, sessionID, role: "user", time: { created: 2 } })
      const store = createStore({}, { session: sessions, message: { parent: [prompt("parent")] } })
      for (const session of sessions) {
        sessionRecords.set(session.id, session)
        sessionMessageRecords.set(session.id, [{ info: prompt(session.id), parts: [] }])
      }
      const { setActionRefs, revertToMessage } = await import("./session-actions")
      setActionRefs(createChildStores([[directory, store]]), () => directory)
      openchamberRouteRequests.length = 0
      restoreWorkspaceFiles = async () => { await fsPromises.writeFile(path("tracked.txt"), "overwritten by file rewind") }

      await expect(revertToMessage("parent", "parent-prompt", { files: false })).rejects.toThrow("A file rewind is already staged")
      expect([...sessionRecords.values()]).toEqual(sessions)
      expect(inputState.pendingSessionRestores.size).toBe(0)
      expect(openchamberRouteRequests.filter(({ path }) => path.includes("/revert/conversation-only"))).toEqual([])
      for (const file of files) expect(await fsPromises.readFile(path(file))).toEqual(bytes)
      expect(openchamberRouteRequests.filter(({ path }) => path.startsWith("/api/fs/reverted-folders"))).toEqual([])
      expect(replyCalls.filter(({ method }) => method === "session.revert.stage")).toEqual([])
    } finally {
      restoreWorkspaceFiles = undefined
      await fsPromises.rm(directory, { recursive: true, force: true })
    }
  })

  test("redo and restore keep a conversation-only boundary out of the file rewind paths after reload", async () => {
    const parent = sessionFixture("parent")
    const olderChild: Session = {
      ...sessionFixture("child"), parentID: parent.id,
      revert: { messageID: "earlier-child", snapshot: "child-snapshot", files: [{ file: "shared.txt", patch: "", additions: 0, deletions: 1, status: "modified" }] },
    }
    const independentChild: Session = {
      ...sessionFixture("child-conversation"), parentID: parent.id,
      revert: { messageID: "child-cut", partID: "openchamber:conversation-revert:v1", files: [] },
    }
    const first: Message = { id: "first", sessionID: parent.id, role: "user", time: { created: 10 } }
    const second: Message = { ...first, id: "second", time: { created: 20 } }
    const store = createStore({}, { session: [parent, olderChild, independentChild], message: { parent: [first, second] } })
    sessionRecords.set(parent.id, parent)
    sessionRecords.set(olderChild.id, olderChild)
    sessionRecords.set(independentChild.id, independentChild)
    sessionMessageRecords.set(olderChild.id, [{ info: { ...first, id: "earlier-child", sessionID: olderChild.id, time: { created: 2 } }, parts: [] }])
    const { setActionRefs, revertToMessage, clearStagedRevert } = await import("./session-actions")
    setActionRefs(createChildStores([[parent.directory, store]]), () => parent.directory)
    openchamberRouteRequests.length = 0

    await revertToMessage(parent.id, first.id, { files: false })
    // The server record outlives a renderer that has lost the mode (or its detail record).
    store.setState({ session: [{ ...parent, revert: { messageID: first.id } }, olderChild, independentChild] })
    await revertToMessage(parent.id, second.id, { redoFrom: first.id })
    expect(sessionRecords.get(parent.id)?.revert?.messageID).toBe(second.id)
    await clearStagedRevert(parent.id)
    await clearStagedRevert(parent.id) // A second window can still show the Restore button.

    expect(sessionRecords.get(parent.id)?.revert).toBeUndefined()
    expect(sessionRecords.get(olderChild.id)).toEqual(olderChild)
    expect(sessionRecords.get(independentChild.id)).toEqual(independentChild)
    expect(replyCalls.filter(({ method }) => method.startsWith("session.revert"))).toEqual([])
    const requests = [{ messageID: first.id }, { messageID: second.id, expectedMessageID: first.id }, { messageID: second.id, clear: true }]
    expect(openchamberRouteRequests.filter(({ path }) => path.includes("/revert/") || path.startsWith("/api/fs/reverted-folders")))
      .toEqual(requests.map((body) => ({ path: "/api/session/parent/revert/conversation-only", body })))
  })

  for (const [runtime, support, error] of [
    ["stock", false, "cannot guarantee a conversation-only rewind"],
    ["unknown", undefined, "Could not determine whether conversation-only rewind is available"],
  ] as const) {
    test(`a persisted conversation-only marker cannot bypass ${runtime} capability authority on restore`, async () => {
      const marker = { messageID: "conversation-cut", partID: "openchamber:conversation-revert:v1" }
      const session = { ...sessionFixture(`restore-${runtime}`), revert: marker }
      const store = createStore({}, { session: [session] })
      sessionRecords.set(session.id, session)
      const { setActionRefs, clearStagedRevert } = await import("./session-actions")
      setActionRefs(createChildStores([[session.directory, store]]), () => session.directory)
      conversationOnlyRewindSupport = support
      openchamberRouteRequests.length = 0

      await expect(clearStagedRevert(session.id)).rejects.toThrow(error)
      expect(sessionRecords.get(session.id)?.revert).toEqual(marker)
      expect(openchamberRouteRequests.filter(({ path }) => path.includes("/revert/conversation-only"))).toEqual([])
    })
  }

  for (const [upstream, support, directory] of [
    ["a v2.11.0 host", "legacy", "/repo"],
    ["a v2.11.0 paired machine", "legacy", "/nodes/aaaaaaaaaaaa/repo"],
    ["a v2.11.0 space", "legacy", "/spaces/a1b2c3d4e5f6/repo"],
    ["VS Code with a capable upstream", true, "/repo"],
  ] as const) {
    test(`stages, redoes and restores a conversation-only cut without the file rewind path on ${upstream}`, async () => {
      const session = { ...sessionFixture("conversation-cut"), directory }
      const first: Message = { id: "first", sessionID: session.id, role: "user", time: { created: 10 } }
      const second: Message = { ...first, id: "second", time: { created: 20 } }
      const store = createStore({}, { session: [session], message: { [session.id]: [first, second] } })
      sessionRecords.set(session.id, session)
      const { setActionRefs, revertToMessage, clearStagedRevert } = await import("./session-actions")
      setActionRefs(createChildStores([[directory, store]]), () => directory)
      conversationOnlyRewindSupport = support
      openchamberRouteRequests.length = 0

      await revertToMessage(session.id, first.id, { files: false })
      expect(sessionRecords.get(session.id)?.revert?.messageID).toBe(first.id)
      await revertToMessage(session.id, second.id, { redoFrom: first.id })
      expect(sessionRecords.get(session.id)?.revert?.messageID).toBe(second.id)
      await clearStagedRevert(session.id)
      expect(sessionRecords.get(session.id)?.revert).toBeUndefined()

      const requests = [{ messageID: first.id }, { messageID: second.id, expectedMessageID: first.id }, { messageID: second.id, clear: true }]
      expect(openchamberRouteRequests.filter(({ path }) => path.includes("/revert/") || path.startsWith("/api/fs/reverted-folders")))
        .toEqual(requests.map((body) => ({ path: `/api/session/${session.id}/revert/conversation-only`, body })))
      expect(replyCalls.filter(({ method }) => method.startsWith("session.revert"))).toEqual([])
    })
  }

  test("blocks redo and restore of an existing conversation-only cut when /api/version answers 404", async () => {
    const marker = { messageID: "first", partID: "openchamber:conversation-revert:v1" }
    const first: Message = { id: "first", sessionID: "restore-404", role: "user", time: { created: 10 } }
    const second: Message = { id: "second", sessionID: "restore-404", role: "user", time: { created: 20 } }
    const session = { ...sessionFixture("restore-404"), revert: marker }
    const store = createStore({}, { session: [session], message: { [session.id]: [first, second] } })
    sessionRecords.set(session.id, session)
    const { setActionRefs, revertToMessage, clearStagedRevert } = await import("./session-actions")
    setActionRefs(createChildStores([[session.directory, store]]), () => session.directory)
    conversationOnlyRewindSupport = 404
    openchamberRouteRequests.length = 0

    await expect(revertToMessage(session.id, second.id, { redoFrom: first.id })).rejects.toThrow("cannot guarantee a conversation-only rewind")
    await expect(clearStagedRevert(session.id)).rejects.toThrow("cannot guarantee a conversation-only rewind")
    expect(openchamberRouteRequests.filter(({ path }) => path.includes("/revert/conversation-only"))).toEqual([])
  })

  test("commits a staged revert when the global snapshot is stale and only the live store has the marker", async () => {
    const session = sessionFixture("stale-global-revert")
    const message: Message = { id: "msg_1", sessionID: session.id, role: "user", time: { created: 1 } }
    const staged = { ...session, revert: { messageID: message.id } }
    const store = createStore({}, { session: [staged], message: { [session.id]: [message] } })
    sessionRecords.set(session.id, staged)
    const previousGlobal = globalActiveSessions
    globalActiveSessions = [session]
    try {
      const { setActionRefs, commitStagedRevert } = await import("./session-actions")
      setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
      await commitStagedRevert(session.id, "/test/project")
      expect(commitRevertCalls).toBe(1)
    } finally {
      globalActiveSessions = previousGlobal
    }
  })

  test("waits before committing a revert for non-prompt input", async () => {
    const session = sessionFixture("session-a")
    sessionRecords.set(session.id, session)
    const message: Message = { id: "msg_2", sessionID: session.id, role: "user", time: { created: 2 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, revertToMessage, commitStagedRevert } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    let releaseStage = () => {}
    stageRevertGate = new Promise<void>((resolve) => { releaseStage = resolve })
    const reverting = revertToMessage(session.id, message.id)
    while (!replyCalls.some((call) => call.method === "session.revert.stage")) await Promise.resolve()
    let committed = false
    const committing = commitStagedRevert(session.id, "/test/project").then(() => { committed = true })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const committedBeforeStage = committed
    releaseStage()
    await Promise.all([reverting, committing])
    expect(committedBeforeStage).toBe(false)
    expect(committed).toBe(true)
    expect(commitRevertCalls).toBe(1)
  })

  test("does not send when the pending revert fails", async () => {
    const session = sessionFixture("session-a")
    const message: Message = { id: "msg_2", sessionID: session.id, role: "user", time: { created: 2 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    failingRevertSessionIds.add(session.id)
    let releaseStage = () => {}
    stageRevertGate = new Promise<void>((resolve) => { releaseStage = resolve })
    const reverting = revertToMessage(session.id, message.id)
    const revertResult = reverting.catch((error: Error) => error)
    while (!replyCalls.some((call) => call.method === "session.revert.stage")) await Promise.resolve()
    let sent = false
    const sending = optimisticSend({ sessionId: session.id, directory: "/test/project", content: "new branch", send: async () => { sent = true } })
    const sendResult = sending.catch((error: Error) => error)
    await new Promise((resolve) => setTimeout(resolve, 10))
    releaseStage()
    expect(await revertResult).toBeInstanceOf(Error)
    expect(await sendResult).toBeInstanceOf(Error)
    expect(sent).toBe(false)
  })

  test("waits for history refresh before sending", async () => {
    const session = sessionFixture("session-a")
    sessionRecords.set(session.id, session)
    const message: Message = { id: "msg_2", sessionID: session.id, role: "user", time: { created: 2 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseRead = () => {}
    refreshGate = new Promise<void>((resolve) => { releaseRead = resolve })
    const reverting = revertToMessage(session.id, message.id, { refresh: true })
    while (!refreshStarted) await Promise.resolve()
    let sent = false
    const sending = optimisticSend({ sessionId: session.id, directory: "/test/project", content: "new branch", send: async () => { sent = true } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const sentBeforeRefresh = sent
    releaseRead()
    await Promise.all([reverting, sending])
    expect(sentBeforeRefresh).toBe(false)
    expect(sent).toBe(true)
  })

  test("holds descendant input during a parent revert", async () => {
    const parent = sessionFixture("parent")
    const child: Session = { ...sessionFixture("child"), parentID: parent.id }
    sessionRecords.set(parent.id, parent)
    sessionRecords.set(child.id, child)
    const message: Message = { id: "msg_2", sessionID: parent.id, role: "user", time: { created: 2 } }
    const store = createStore({}, { session: [parent, child], message: { [parent.id]: [message] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseRead = () => {}
    messageReadGate = new Promise<void>((resolve) => { releaseRead = resolve })
    const reverting = revertToMessage(parent.id, message.id)
    while (!replyCalls.some((call) => call.method === "session.messages" && call.params.sessionID === child.id)) await Promise.resolve()
    let sent = false
    const sending = optimisticSend({ sessionId: child.id, directory: "/test/project", content: "child prompt", send: async () => { sent = true } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const sentBeforeCascade = sent
    releaseRead()
    await Promise.all([reverting, sending])
    expect(sentBeforeCascade).toBe(false)
    expect(sent).toBe(true)
  })

  test("includes a child created during history refresh and holds its input", async () => {
    const parent = sessionFixture("parent")
    const child: Session = { ...sessionFixture("child"), parentID: parent.id }
    const parentMessage: Message = { id: "parent-message", sessionID: parent.id, role: "user", time: { created: 2 } }
    const childMessage: Message = { id: "child-message", sessionID: child.id, role: "user", time: { created: 3 } }
    sessionRecords.set(parent.id, parent)
    sessionRecords.set(child.id, child)
    sessionMessageRecords.set(child.id, [{ info: childMessage, parts: [] }])
    const store = createStore({}, { session: [parent], message: { [parent.id]: [parentMessage], [child.id]: [childMessage] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseRead = () => {}
    refreshGate = new Promise<void>((resolve) => { releaseRead = resolve })
    const reverting = revertToMessage(parent.id, parentMessage.id, { refresh: true })
    while (!refreshStarted) await Promise.resolve()
    store.setState({ session: [parent, child] })
    let sent = false
    const sending = optimisticSend({ sessionId: child.id, directory: "/test/project", content: "child prompt", send: async () => { sent = true } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const sentBeforeRefresh = sent
    releaseRead()
    await Promise.all([reverting, sending])
    expect(sentBeforeRefresh).toBe(false)
    expect(replyCalls.some((call) => call.method === "session.revert.stage" && call.params.sessionID === child.id)).toBe(true)
    expect(sent).toBe(true)
  })

  test("waits for an issued revert after a runtime round trip", async () => {
    const session = sessionFixture("runtime-session")
    sessionRecords.set(session.id, session)
    const message: Message = { id: "msg_2", sessionID: session.id, role: "user", time: { created: 2 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseStage = () => {}
    stageRevertGate = new Promise<void>((resolve) => { releaseStage = resolve })
    const reverting = revertToMessage(session.id, message.id).catch((error: Error) => error)
    while (!replyCalls.some((call) => call.method === "session.revert.stage")) await Promise.resolve()
    runtimeGeneration += 2
    inputState.setPendingSessionRestore(session.id, "newer draft")
    let sent = false
    const sending = optimisticSend({ sessionId: session.id, directory: "/test/project", content: "new runtime", send: async () => { sent = true } }).catch((error: Error) => error)
    await new Promise((resolve) => setTimeout(resolve, 10))
    const sentBeforeOldStage = sent
    releaseStage()
    expect(await reverting).toBeInstanceOf(Error)
    expect(await sending).toBeInstanceOf(Error)
    expect(sentBeforeOldStage).toBe(false)
    expect(sent).toBe(false)
    expect(store.getState().session[0].revert?.messageID).toBe(message.id)
    expect(inputState.pendingSessionRestores.get(session.id)).toBe("newer draft")
  })

  test("does not apply a stale reconciliation over a newer revert", async () => {
    const session = sessionFixture("reconcile-session")
    sessionRecords.set(session.id, session)
    const first: Message = { id: "msg_1", sessionID: session.id, role: "user", time: { created: 1 } }
    const second: Message = { id: "msg_2", sessionID: session.id, role: "user", time: { created: 2 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [first, second] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseStage = () => {}
    stageRevertGate = new Promise<void>((resolve) => { releaseStage = resolve })
    const stale = revertToMessage(session.id, first.id).catch((error: Error) => error)
    while (!replyCalls.some((call) => call.method === "session.revert.stage")) await Promise.resolve()
    runtimeGeneration += 2
    let releaseRead = () => {}
    sessionReadGate = new Promise<void>((resolve) => { releaseRead = resolve })
    let sent = false
    const sending = optimisticSend({ sessionId: session.id, directory: "/test/project", content: "new prompt", send: async () => { sent = true } }).catch((error: Error) => error)
    releaseStage()
    await stale
    while (!gatedSessionReadStarted) await Promise.resolve()
    const newer = revertToMessage(session.id, second.id)
    await newer
    releaseRead()
    expect(await sending).toBeInstanceOf(Error)
    expect(sent).toBe(false)
    expect(store.getState().session[0].revert?.messageID).toBe(second.id)
  })

  test("does not restore a cleared revert from an older reconciliation read", async () => {
    const session = sessionFixture("clear-session")
    sessionRecords.set(session.id, session)
    const message: Message = { id: "msg_1", sessionID: session.id, role: "user", time: { created: 1 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, clearStagedRevert, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseStage = () => {}
    stageRevertGate = new Promise<void>((resolve) => { releaseStage = resolve })
    const stale = revertToMessage(session.id, message.id).catch((error: Error) => error)
    while (!replyCalls.some((call) => call.method === "session.revert.stage")) await Promise.resolve()
    runtimeGeneration += 2
    let releaseRead = () => {}
    sessionReadGate = new Promise<void>((resolve) => { releaseRead = resolve })
    const sending = optimisticSend({ sessionId: session.id, directory: "/test/project", content: "new prompt", send: async () => {} }).catch((error: Error) => error)
    releaseStage()
    await stale
    while (!gatedSessionReadStarted) await Promise.resolve()
    await clearStagedRevert(session.id)
    releaseRead()
    expect(await sending).toBeInstanceOf(Error)
    expect(store.getState().session[0].revert).toBeUndefined()
  })

  test("reconciles and commits a stage whose response was lost before admitting non-prompt input", async () => {
    const session = sessionFixture("lost-stage")
    sessionRecords.set(session.id, session)
    const message: Message = { id: "msg_1", sessionID: session.id, role: "user", time: { created: 1 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, revertToMessage, commitStagedRevert } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    lostStageResponseSessionIds.add(session.id)

    expect(await revertToMessage(session.id, message.id).catch((error: Error) => error)).toBeInstanceOf(Error)
    // The rollback hides the marker the server now holds.
    expect(store.getState().session[0].revert).toBeUndefined()
    expect(sessionRecords.get(session.id)?.revert?.messageID).toBe(message.id)

    await commitStagedRevert(session.id, "/test/project")
    expect(replyCalls.filter((call) => call.method === "session.get" && call.params.sessionID === session.id)).toHaveLength(1)
    expect(store.getState().session[0].revert?.messageID).toBe(message.id)
    expect(commitRevertCalls).toBe(1)
  })

  test("keeps input blocked and the reconciliation pending when the read after a lost stage fails", async () => {
    const session = sessionFixture("lost-stage-read")
    sessionRecords.set(session.id, session)
    const message: Message = { id: "msg_1", sessionID: session.id, role: "user", time: { created: 1 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, revertToMessage, commitStagedRevert } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    lostStageResponseSessionIds.add(session.id)
    await revertToMessage(session.id, message.id).catch(() => undefined)

    sessionReadErrorOnce = new Error("session.get: network error")
    expect(await commitStagedRevert(session.id, "/test/project").catch((error: Error) => error)).toBeInstanceOf(Error)
    expect(commitRevertCalls).toBe(0)
    expect(store.getState().session[0].revert).toBeUndefined()

    await commitStagedRevert(session.id, "/test/project")
    expect(store.getState().session[0].revert?.messageID).toBe(message.id)
    expect(commitRevertCalls).toBe(1)
  })

  test("shares an in-flight reconciliation read between concurrent sends", async () => {
    const session = sessionFixture("shared-read")
    sessionRecords.set(session.id, session)
    const message: Message = { id: "msg_1", sessionID: session.id, role: "user", time: { created: 1 } }
    const store = createStore({}, { session: [session], message: { [session.id]: [message] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseStage = () => {}
    stageRevertGate = new Promise<void>((resolve) => { releaseStage = resolve })
    const stale = revertToMessage(session.id, message.id).catch((error: Error) => error)
    while (!replyCalls.some((call) => call.method === "session.revert.stage")) await Promise.resolve()
    runtimeGeneration += 2
    let releaseRead = () => {}
    sessionReadGate = new Promise<void>((resolve) => { releaseRead = resolve })
    const send = () => optimisticSend({ sessionId: session.id, directory: "/test/project", content: "new prompt", send: async () => {} }).catch((error: Error) => error)
    const first = send()
    releaseStage()
    await stale
    while (!gatedSessionReadStarted) await Promise.resolve()
    const second = send()
    await new Promise((resolve) => setTimeout(resolve, 10))
    const readsBeforeRelease = replyCalls.filter((call) => call.method === "session.get").length
    releaseRead()
    await Promise.all([first, second])
    expect(readsBeforeRelease).toBe(1)
  })

  test("a parent commit does not wait for a child's independent revert", async () => {
    const parent: Session = { ...sessionFixture("parent"), revert: { messageID: "parent-message" } }
    // A failed stage leaves its session for the next input to reconcile, so
    // this child keeps an id of its own.
    const child: Session = { ...sessionFixture("independent-child"), parentID: parent.id }
    const message: Message = { id: "child-message", sessionID: child.id, role: "user", time: { created: 2 } }
    sessionRecords.set(child.id, child)
    const store = createStore({}, { session: [parent, child], message: { [child.id]: [message] } })
    const { setActionRefs, revertToMessage, commitSessionRevert } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    let releaseChild = () => {}
    stageRevertGate = new Promise<void>((resolve) => { releaseChild = resolve })
    failingRevertSessionIds.add(child.id)
    const reverting = revertToMessage(child.id, message.id).catch((error: Error) => error)
    while (!replyCalls.some((call) => call.method === "session.revert.stage")) await Promise.resolve()
    let committed = false
    const committing = commitSessionRevert(parent.id, "/test/project").then(() => { committed = true })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const committedBeforeChild = committed
    releaseChild()
    await Promise.all([reverting, committing])
    expect(committedBeforeChild).toBe(true)
    expect(commitRevertCalls).toBe(1)
  })

  test("a parent-only commit does not hold a child's input", async () => {
    const parent = sessionFixture("parent")
    const child: Session = { ...sessionFixture("child"), parentID: parent.id }
    const store = createStore({}, { session: [parent, child] })
    const { setActionRefs, setOptimisticRefs, commitSessionRevert, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseCommit = () => {}
    commitRevertGate = new Promise<void>((resolve) => { releaseCommit = resolve })
    const committing = commitSessionRevert(parent.id, "/test/project")
    while (commitRevertCalls === 0) await Promise.resolve()
    let sent = false
    const sending = optimisticSend({ sessionId: child.id, directory: "/test/project", content: "child prompt", send: async () => { sent = true } })
    await new Promise((resolve) => setTimeout(resolve, 10))
    const sentBeforeCommit = sent
    releaseCommit()
    await Promise.all([committing, sending])
    expect(sentBeforeCommit).toBe(true)
  })

  test("keeps sibling input waiting until every earlier revert settles", async () => {
    const parent = sessionFixture("parent")
    const a: Session = { ...sessionFixture("a"), parentID: parent.id }
    const b: Session = { ...sessionFixture("b"), parentID: parent.id }
    const message = (id: string): Message => ({ id: `msg-${id}`, sessionID: id, role: "user", time: { created: 2 } })
    for (const session of [parent, a, b]) sessionRecords.set(session.id, session)
    const store = createStore({}, { session: [parent, a, b], message: { parent: [message("parent")], a: [message("a")], b: [message("b")] } })
    const { setActionRefs, setOptimisticRefs, revertToMessage, optimisticSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    setOptimisticRefs(() => {}, () => {})
    let releaseA = () => {}
    let releaseB = () => {}
    stageRevertGates.set("a", new Promise<void>((resolve) => { releaseA = resolve }))
    stageRevertGates.set("b", new Promise<void>((resolve) => { releaseB = resolve }))
    failingRevertSessionIds.add("a")
    const first = revertToMessage("a", "msg-a").catch((error: Error) => error)
    const second = revertToMessage("b", "msg-b")
    while (replyCalls.filter((call) => call.method === "session.revert.stage").length < 2) await Promise.resolve()
    const parentRevert = revertToMessage("parent", "msg-parent").catch((error: Error) => error)
    releaseA()
    expect(await first).toBeInstanceOf(Error)
    await new Promise((resolve) => setTimeout(resolve, 10))
    let sent = false
    const sending = optimisticSend({ sessionId: "b", directory: "/test/project", content: "child prompt", send: async () => { sent = true } }).catch((error: Error) => error)
    await new Promise((resolve) => setTimeout(resolve, 10))
    const sentBeforeB = sent
    releaseB()
    await second
    expect(await parentRevert).toBeInstanceOf(Error)
    expect(await sending).toBeInstanceOf(Error)
    expect(sentBeforeB).toBe(false)
    expect(sent).toBe(false)
  })

  test("routes revert through the session directory instead of the current directory", async () => {
    const session = sessionFixture("session-a")
    sessionRecords.set(session.id, session)
    const targetMessage = { id: "msg_2", sessionID: "session-a", role: "user", time: { created: 2 } } as Message
    const targetPart = { id: "prt_2", messageID: "msg_2", type: "text", text: "edit this" } as Part
    const sessionStore = createStore({}, {
      session: [session],
      message: { "session-a": [targetMessage] },
      part: { "msg_2": [targetPart] },
    })
    const currentStore = createStore({})
    const childStores = createChildStores([
      ["/test/project", sessionStore],
      ["/current/project", currentStore],
    ])
    const { setActionRefs, revertToMessage } = await import("./session-actions")
    setActionRefs(childStores, () => "/current/project")

    await revertToMessage("session-a", "msg_2")

    expect(replyCalls.find((call) => call.method === "session.revert.stage")?.params.directory).toBe("/test/project")
    expect((sessionStore.getState().session[0] as Session & { revert?: { messageID?: string } }).revert?.messageID).toBe("msg_2")
    expect(currentStore.getState().session).toHaveLength(0)
    expect(inputState.pendingSessionRestores.get("session-a")).toBe("edit this")
    // The reverted message's session, not whatever address was left behind.
    expect(inputState.pendingInputText).toBe("previous draft")
    expect(inputState.pendingInputTarget).toBeNull()
  })

  test("cuts the transcript at the message's context carriers so they leave with it", async () => {
    const session = sessionFixture("session-a")
    sessionRecords.set(session.id, session)
    const earlier = { id: "msg_1", sessionID: "session-a", role: "user", time: { created: 1 } } as Message
    const firstCarrier = { id: "msg_ctx_1", sessionID: "session-a", role: "synthetic", time: { created: 2 }, text: "quoted selection" } as Message
    const secondCarrier = { id: "msg_ctx_2", sessionID: "session-a", role: "synthetic", time: { created: 3 }, text: "review comment" } as Message
    const targetMessage = { id: "msg_2", sessionID: "session-a", role: "user", time: { created: 4 } } as Message
    const sessionStore = createStore({}, {
      session: [session],
      message: { "session-a": [earlier, firstCarrier, secondCarrier, targetMessage] },
      part: { "msg_2": [{ id: "prt_2", messageID: "msg_2", type: "text", text: "edit this" } as Part] },
    })
    const { setActionRefs, revertToMessage } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", sessionStore]]), () => "/test/project")
    openchamberRouteRequests.length = 0

    await revertToMessage("session-a", "msg_2")

    expect(replyCalls.find((call) => call.method === "session.revert.stage")?.params.messageID).toBe("msg_ctx_1")
    expect((sessionStore.getState().session[0] as Session & { revert?: { messageID?: string } }).revert?.messageID).toBe("msg_ctx_1")
    expect(inputState.pendingSessionRestores.get("session-a")).toBe("edit this")
  })

  test("rolls back optimistic revert when the SDK returns an error", async () => {
    const session = sessionFixture("session-a")
    const targetMessage = { id: "msg_2", sessionID: "session-a", role: "user", time: { created: 2 } } as Message
    const targetPart = { id: "prt_2", messageID: "msg_2", type: "text", text: "edit this" } as Part
    const sessionStore = createStore({}, {
      session: [session],
      message: { "session-a": [targetMessage] },
      part: { "msg_2": [targetPart] },
    })
    const childStores = createChildStores([["/test/project", sessionStore]])
    failingRevertSessionIds.add("session-a")
    inputState.setPendingSessionRestore("session-a", "earlier restore")
    inputState.setPendingSessionRestore("session-other", "other restore")

    const { setActionRefs, revertToMessage } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    let thrown: unknown
    try {
      await revertToMessage("session-a", "msg_2")
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(Error)
    expect((thrown as Error).message).toContain("session.revert.stage failed (500)")
    expect((sessionStore.getState().session[0] as Session & { revert?: { messageID?: string } }).revert).toBe(undefined)
    expect(inputState.pendingInputText).toBe("previous draft")
    expect(inputState.pendingSessionRestores.get("session-a")).toBe("earlier restore")
    expect(inputState.pendingSessionRestores.get("session-other")).toBe("other restore")
  })

  test("reverts recursive descendants at their first user message on or after the parent cutoff", async () => {
    const rootMessage = { id: "root-cutoff", sessionID: "root", role: "user", time: { created: 20 } } as Message
    const sessions = [
      { ...sessionFixture("root"), directory: "/tree", time: { created: 1, updated: 1 } },
      { ...sessionFixture("child"), parentID: "root", directory: "/tree", time: { created: 2, updated: 2 } },
      { ...sessionFixture("grandchild"), parentID: "child", directory: "/tree", time: { created: 3, updated: 3 } },
      { ...sessionFixture("old-child"), parentID: "root", directory: "/tree", time: { created: 4, updated: 4 } },
    ] as Session[]
    const store = createStore({}, { session: sessions, message: { root: [rootMessage] } })
    sessionMessageRecords.set("child", [
      { info: { id: "child-before", sessionID: "child", role: "user", time: { created: 10 } } as Message, parts: [] },
      { info: { id: "child-boundary", sessionID: "child", role: "user", time: { created: 20 } } as Message, parts: [] },
      { info: { id: "child-later", sessionID: "child", role: "user", time: { created: 30 } } as Message, parts: [] },
    ])
    sessionMessageRecords.set("grandchild", [
      { info: { id: "grandchild-assistant", sessionID: "grandchild", role: "assistant", time: { created: 20 } } as Message, parts: [] },
      { info: { id: "grandchild-user", sessionID: "grandchild", role: "user", time: { created: 21 } } as Message, parts: [] },
    ])
    sessionMessageRecords.set("old-child", [
      { info: { id: "old-child-user", sessionID: "old-child", role: "user", time: { created: 19 } } as Message, parts: [] },
    ])

    const { setActionRefs, revertToMessage } = await import("./session-actions")
    setActionRefs(createChildStores([["/tree", store]]), () => "/tree")

    await revertToMessage("root", "root-cutoff")

    expect(replyCalls.filter((call) => call.method === "session.revert.stage").map((call) => [
      call.params.sessionID,
      call.params.messageID,
    ])).toEqual([
      ["child", "child-boundary"],
      ["grandchild", "grandchild-user"],
      ["root", "root-cutoff"],
    ])
  })

  test("reverting a subagent run report reverts its child from the start and leaves the composer alone", async () => {
    const earlier = { id: "root-context", sessionID: "root", role: "synthetic", time: { created: 5 }, text: "ctx" } as Message
    const report = {
      id: "root-report",
      sessionID: "root",
      role: "synthetic",
      time: { created: 40 },
      text: "done",
      metadata: { source: "subagent", childID: "child", state: "completed" },
    } as Message
    const sessions = [
      { ...sessionFixture("root"), directory: "/tree", time: { created: 1, updated: 1 } },
      { ...sessionFixture("child"), parentID: "root", directory: "/tree", time: { created: 10, updated: 10 } },
    ] as Session[]
    const store = createStore({}, { session: sessions, message: { root: [earlier, report] } })
    sessionMessageRecords.set("child", [
      { info: { id: "child-prompt", sessionID: "child", role: "user", time: { created: 11 } } as Message, parts: [] },
    ])
    inputState.pendingInputText = "still typing"

    const { setActionRefs, revertToMessage } = await import("./session-actions")
    setActionRefs(createChildStores([["/tree", store]]), () => "/tree")

    await revertToMessage("root", "root-report")

    expect(replyCalls.filter((call) => call.method === "session.revert.stage").map((call) => [
      call.params.sessionID,
      call.params.messageID,
    ])).toEqual([
      ["child", "child-prompt"],
      ["root", "root-report"],
    ])
    expect(inputState.pendingInputText).toBe("still typing")
  })

  test("continues reverting other descendants and the parent when one child fails", async () => {
    const rootMessage = { id: "root-cutoff", sessionID: "root", role: "user", time: { created: 20 } } as Message
    const sessions = [
      { ...sessionFixture("root"), directory: "/tree", time: { created: 1, updated: 1 } },
      { ...sessionFixture("failing-child"), parentID: "root", directory: "/tree", time: { created: 2, updated: 2 } },
      { ...sessionFixture("healthy-child"), parentID: "root", directory: "/tree", time: { created: 3, updated: 3 } },
    ] as Session[]
    const store = createStore({}, { session: sessions, message: { root: [rootMessage] } })
    for (const id of ["failing-child", "healthy-child"]) {
      sessionMessageRecords.set(id, [{
        info: { id: `${id}-target`, sessionID: id, role: "user", time: { created: 20 } } as Message,
        parts: [],
      }])
    }
    failingRevertSessionIds.add("failing-child")

    const { setActionRefs, revertToMessage } = await import("./session-actions")
    setActionRefs(createChildStores([["/tree", store]]), () => "/tree")

    await revertToMessage("root", "root-cutoff")

    expect(replyCalls.filter((call) => call.method === "session.revert.stage").map((call) => call.params.sessionID)).toEqual([
      "failing-child",
      "healthy-child",
      "root",
    ])
  })

  test("aborts a busy descendant before reverting it", async () => {
    const rootMessage = { id: "root-cutoff", sessionID: "root", role: "user", time: { created: 20 } } as Message
    const sessions = [
      { ...sessionFixture("root"), directory: "/tree", time: { created: 1, updated: 1 } },
      { ...sessionFixture("busy-child"), parentID: "root", directory: "/tree", time: { created: 2, updated: 2 } },
      { ...sessionFixture("idle-child"), parentID: "root", directory: "/tree", time: { created: 3, updated: 3 } },
    ] as Session[]
    const store = createStore({}, {
      session: sessions,
      message: { root: [rootMessage] },
      session_status: { "busy-child": { type: "busy" }, "idle-child": { type: "idle" } },
    })
    for (const id of ["busy-child", "idle-child"]) {
      sessionMessageRecords.set(id, [{
        info: { id: `${id}-target`, sessionID: id, role: "user", time: { created: 20 } } as Message,
        parts: [],
      }])
    }

    const { setActionRefs, revertToMessage } = await import("./session-actions")
    setActionRefs(createChildStores([["/tree", store]]), () => "/tree")

    await revertToMessage("root", "root-cutoff")

    expect(replyCalls.filter((call) => call.method === "session.abort").map((call) => call.params.sessionID))
      .toEqual(["busy-child"])
    const busyAbortIndex = replyCalls.findIndex((call) => call.method === "session.abort")
    const busyRevertIndex = replyCalls.findIndex(
      (call) => call.method === "session.revert.stage" && call.params.sessionID === "busy-child",
    )
    expect(busyAbortIndex).toBeLessThan(busyRevertIndex)
    expect(replyCalls.filter((call) => call.method === "session.revert.stage").map((call) => call.params.sessionID)).toEqual([
      "busy-child",
      "idle-child",
      "root",
    ])
  })
})

describe("revertToMessage paged message lookup", () => {
  beforeEach(() => {
    replyCalls.length = 0
    sessionMessageRecords.clear()
    sessionRecords.clear()
    failingRevertSessionIds.clear()
    cursorMessagePages = null
    Object.assign(inputState, {
      pendingInputText: "",
      pendingInputMode: "replace",
      attachedFiles: [],
    })
  })

  test("stages the revert when the target message is only on a later page", async () => {
    const session = sessionFixture("session-a")
    sessionRecords.set(session.id, session)
    const newer: Message = { id: "msg_newer", sessionID: "session-a", role: "user", time: { created: 3 } }
    const older: Message = { id: "msg_old", sessionID: "session-a", role: "user", time: { created: 1 } }
    const sessionStore = createStore({}, {
      session: [session],
      message: { "session-a": [newer] },
      part: {},
    })
    const currentStore = createStore({})
    const childStores = createChildStores([
      ["/test/project", sessionStore],
      ["/current/project", currentStore],
    ])
    // The local store holds only the newest page; the target sits behind a cursor.
    cursorMessagePages = [
      { items: [{ info: newer, parts: [] }], cursor: { next: "1" } },
      { items: [{ info: older, parts: [] }], cursor: {} },
    ]
    const { setActionRefs, revertToMessage } = await import("./session-actions")
    setActionRefs(childStores, () => "/current/project")

    await revertToMessage("session-a", "msg_old")

    expect(replyCalls.find((call) => call.method === "session.revert.stage")?.params.messageID).toBe("msg_old")
    expect(sessionStore.getState().session[0]?.revert?.messageID).toBe("msg_old")
    expect(replyCalls.filter((call) => call.method === "session.messages")).toHaveLength(2)
  })
})

describe("dismissPermission passes directory", () => {
  beforeEach(() => {
    replyCalls.length = 0
    formReplyError = null
    permissionReplyError = null
  })

  test("passes directory and reply=reject", async () => {
    const permission: PermissionRequest = {
      id: "perm-10",
      sessionID: "session-a",
      action: "edit",
      resources: [],
      metadata: {},
    }

    const store = createStore({ "session-a": [permission] })
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, dismissPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await dismissPermission("session-a", "perm-10")

    expect(replyCalls.length).toBe(1)
    expect(replyCalls[0].params.requestID).toBe("perm-10")
    expect(replyCalls[0].params.reply).toBe("reject")
    expect(replyCalls[0].params.directory).toBe("/test/project")
  })

  test("a failed record read rejects nothing and keeps the permission pending (#6555)", async () => {
    const permission = buildPermission("perm-unread", "session-unread")
    const store = createStore({ "session-unread": [permission] })
    fetchedSessionRecords.clear()

    const { setActionRefs, dismissPermission } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await expect(dismissPermission("session-unread", "perm-unread")).rejects.toThrow()

    expect(replyCalls.filter((call) => call.method === "permission.reply")).toHaveLength(0)
    expect(store.getState().permission["session-unread"]).toEqual([permission])
  })
})

describe("replyToForm passes directory", () => {
  // Seeded here so each test stands alone: the reply needs the form session's record.
  beforeEach(() => {
    replyCalls.length = 0
    formReplyError = null
    sessionRecords.clear()
    fetchedSessionRecords.clear()
    sessionRecords.set("session-a", sessionFixture("session-a"))
  })
  afterEach(() => {
    sessionRecords.clear()
  })

  test("passes directory to form.reply", async () => {
    const childStores = createChildStores([])

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await replyToForm("session-a", "q-1", { choice: true })

    expect(replyCalls.length).toBe(1)
    expect(replyCalls[0].params.formID).toBe("q-1")
    expect(replyCalls[0].params.directory).toBe("/test/project")
    expect(replyCalls.filter((call) => call.method.endsWith(".reply") || call.method === "form.cancel").map((call) => call.params.directory)).toEqual(["/test/project"])
  })

  test("removes stale form from child store when reply returns not found", async () => {
    const form = buildForm("q-stale", "session-a")
    const store = createStore({}, { form: { "session-a": [form] } })
    const childStores = createChildStores([["/test/project", store]])
    formReplyError = Object.assign(new Error("form.reply failed (404): FormNotFoundError"), { status: 404 })

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    let thrown: unknown
    try {
      await replyToForm("session-a", "q-stale", { choice: true })
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(Error)
    expect(store.getState().form["session-a"]).toBe(undefined)
  })
})

describe("cancelForm passes directory", () => {
  beforeEach(() => {
    replyCalls.length = 0
    formReplyError = null
    formCancelError = null
    sessionRecords.clear()
    fetchedSessionRecords.clear()
  })
  afterEach(() => {
    sessionRecords.clear()
    fetchedSessionRecords.clear()
  })

  test("passes directory to form.cancel", async () => {
    const childStores = createChildStores([])

    const { setActionRefs, cancelForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    sessionRecords.set("session-a", sessionFixture("session-a"))
    await cancelForm("session-a", "q-2")

    expect(replyCalls.length).toBe(1)
    expect(replyCalls[0].params.formID).toBe("q-2")
    expect(replyCalls[0].params.directory).toBe("/test/project")
  })

  test("a worktree form whose record no store holds is cancelled on the record's own directory (#6555)", async () => {
    const form = buildForm("q-wt", "session-wt")
    const store = createStore({}, { form: { "session-wt": [form] } })
    fetchedSessionRecords.set("session-wt", { ...sessionFixture("session-wt"), directory: "/test/project/wt" })

    const { setActionRefs, cancelForm } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await cancelForm("session-wt", "q-wt")

    expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.directory)).toEqual(["/test/project/wt"])
    expect(store.getState().form["session-wt"]).toBe(undefined)
  })

  test("a failed record read cancels nothing and keeps the form pending (#6555)", async () => {
    const form = buildForm("q-unread", "session-unread")
    const store = createStore({}, { form: { "session-unread": [form] } })

    const { setActionRefs, cancelForm } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    let thrown: unknown
    try {
      await cancelForm("session-unread", "q-unread")
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(Error)
    expect(isFormRequestNotFoundError(thrown)).toBe(false)
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    expect(store.getState().form["session-unread"]).toEqual([form])
  })
})

describe("replyToForm applies the composer selection", () => {
  const OTHER_MODEL = { providerID: "openai", id: "gpt-6" }
  const SESSION_MODEL = { providerID: "anthropic", id: "claude-3" }
  const seedSession = (id: string, overrides: Partial<Session> = {}) => {
    const record: Session = { ...sessionFixture(id), model: SESSION_MODEL, agent: "build", ...overrides }
    sessionRecords.set(id, record)
    // SAFETY: the selection helpers read only the session slice of the state.
    directoryStateOverride = () => ({ session: [record] }) as State
    return record
  }
  const replyInMainChat = async (sessionId = "session-a", answer: Record<string, boolean> = { choice: true }) => {
    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(createChildStores([]), () => "/test/project")
    return replyToForm(sessionId, "q-1", answer)
  }
  const replyMethods = () => replyCalls.map((call) => call.method).filter((method) => method !== "session.get")
  const reset = () => {
    replyCalls.length = 0
    formReplyError = null
    selectionApplyError = null
    agentUnavailableForSelection = false
    selectionApplyGate = null
    directoryStateOverride = null
    configState = { currentProviderId: "", currentModelId: "" }
    listedAgents = []
    mainSessionId = null
    selectionPicks.models.clear()
    selectionPicks.agents.clear()
    selectionPicks.efforts.clear()
    selectionPicks.switched = false
    selectionPicks.settled.length = 0
    sessionRecords.clear()
    fetchedSessionRecords.clear()
    globalActiveSessions = []
    globalArchivedSessions.length = 0
  }

  beforeEach(reset)
  afterEach(reset)

  test("switches the main chat's session to the composer's selection before the answer", async () => {
    mainSessionId = "session-a"
    seedSession("session-a")
    selectionPicks.agents.set("session-a", "plan")
    configState = { currentProviderId: "openai", currentModelId: "gpt-6", currentVariant: "high", currentAgentName: "build" }

    await replyInMainChat()

    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({
      model: { ...OTHER_MODEL, variant: "high" },
      agent: "plan",
    })
    expect(selectionPicks.settled).toEqual(["session-a:openai/gpt-6"])
  })

  test("[issue-7456] a model the composer only shows is not applied to the answer", async () => {
    mainSessionId = "session-a"
    seedSession("session-a")
    listedAgents = ["build"]
    configState = { currentProviderId: "openai", currentModelId: "gpt-6", currentVariant: "high", currentAgentName: "build" }

    await replyInMainChat()

    expect(replyMethods()).toEqual(["form.reply"])
  })

  test("an explicit Default takes the session off its effort", async () => {
    mainSessionId = "session-a"
    seedSession("session-a", { model: { ...SESSION_MODEL, variant: "high" } })
    configState = { currentProviderId: "anthropic", currentModelId: "claude-3", currentVariant: "high", variantOverride: null, currentAgentName: "build" }
    selectionPicks.models.set("session-a", { providerId: "anthropic", modelId: "claude-3" })
    listedAgents = ["build"]

    await replyInMainChat()

    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({ model: SESSION_MODEL })
  })

  test("a failed switch leaves the answer unsent and the pick in place", async () => {
    mainSessionId = "session-a"
    seedSession("session-a")
    configState = { currentProviderId: "openai", currentModelId: "gpt-6" }
    selectionApplyError = new Error("model switch failed")
    selectionPicks.models.set("session-a", { providerId: "openai", modelId: "gpt-6" })

    await expect(replyInMainChat()).rejects.toThrow("model switch failed")

    expect(replyMethods()).toEqual([])
    expect(selectionPicks.settled).toEqual([])
  })

  test("a failed session read still sends a model-only answer, with the picked model stated explicitly", async () => {
    mainSessionId = "session-a"
    seedSession("session-a")
    // The server read fails; the cache alone already matches the pick.
    sessionRecords.clear()
    configState = { currentProviderId: "anthropic", currentModelId: "claude-3" }
    selectionPicks.models.set("session-a", { providerId: "anthropic", modelId: "claude-3" })

    await replyInMainChat()

    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({ model: SESSION_MODEL })
  })

  test("a changed agent the folder lacks leaves the form pending, and the error names it", async () => {
    mainSessionId = "session-a"
    seedSession("session-a", { agent: "plan" })
    configState = { currentProviderId: "anthropic", currentModelId: "claude-3", currentAgentName: "build" }
    agentUnavailableForSelection = true

    const error = await replyInMainChat().then(() => null, (caught: Error) => caught)

    expect(agentUnavailableFrom(error)).toBe("build")
    expect(replyMethods()).toEqual([])
  })

  test("an unchanged agent the folder's catalog lacks is still checked", async () => {
    mainSessionId = "session-a"
    seedSession("session-a")
    configState = { currentProviderId: "anthropic", currentModelId: "claude-3", currentAgentName: "build" }
    agentUnavailableForSelection = true

    const error = await replyInMainChat().then(() => null, (caught: Error) => caught)

    expect(agentUnavailableFrom(error)).toBe("build")
    expect(replyMethods()).toEqual([])
  })

  test("an unchanged selection switches nothing", async () => {
    mainSessionId = "session-a"
    seedSession("session-a")
    listedAgents = ["build"]
    configState = { currentProviderId: "anthropic", currentModelId: "claude-3", currentAgentName: "build" }

    await replyInMainChat()

    expect(replyMethods()).toEqual(["form.reply"])
  })

  test("a composer whose catalog has not loaded switches nothing", async () => {
    mainSessionId = "session-a"
    seedSession("session-a")

    await replyInMainChat()

    expect(replyMethods()).toEqual(["form.reply"])
  })

  test("Auto reaches the session as the sentinel before the answer", async () => {
    // The sentinel marks the session; the server then routes the reply to the
    // concrete model before forwarding it (routing/routes.http.test.js).
    mainSessionId = "session-a"
    seedSession("session-a")
    listedAgents = ["build"]
    configState = { currentProviderId: "openchamber", currentModelId: "auto", currentAgentName: "build" }

    await replyInMainChat()

    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({
      model: { providerID: "openchamber", id: "auto" },
    })
  })

  for (const surface of ["a pinned chat", "a /btw fork"]) {
    test(`${surface} replies with its own picks, never the main chat's`, async () => {
      mainSessionId = "session-main"
      configState = { currentProviderId: "google", currentModelId: "gemini", currentVariant: "max", currentAgentName: "review" }
      seedSession("session-a")
      selectionPicks.models.set("session-a", { providerId: "openai", modelId: "gpt-6" })
      selectionPicks.agents.set("session-a", "plan")
      selectionPicks.efforts.set("session-a/plan/openai/gpt-6", "low")

      await replyInMainChat()

      expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({
        model: { ...OTHER_MODEL, variant: "low" },
        agent: "plan",
      })
    })
  }

  test("an effort-only change in a pinned chat keeps the session's model and agent", async () => {
    mainSessionId = "session-main"
    configState = { currentProviderId: "google", currentModelId: "gemini", currentAgentName: "review" }
    seedSession("session-a", { model: { ...SESSION_MODEL, variant: "low" } })
    selectionPicks.efforts.set("session-a/build/anthropic/claude-3", "high")

    await replyInMainChat()

    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({
      model: { ...SESSION_MODEL, variant: "high" },
    })
  })

  test("a child session answered from its parent keeps what it is bound to", async () => {
    mainSessionId = "session-parent"
    configState = { currentProviderId: "google", currentModelId: "gemini", currentVariant: "max", currentAgentName: "review" }
    seedSession("session-a", { model: { ...SESSION_MODEL, variant: "low" }, agent: "workflow" })

    await replyInMainChat()

    expect(replyCalls.map((call) => call.method)).toEqual(["form.reply"])
  })

  test("an open subagent answers on its own record, never the composer's (#6555)", async () => {
    // The subagent's chat can be opened straight from a notification, before
    // the composer's config has followed its record, so the app-wide config
    // still holds the previous chat's selection. Answering must not switch
    // the subagent off the agent and model it runs on.
    mainSessionId = "session-a"
    configState = { currentProviderId: "google", currentModelId: "gemini", currentVariant: "max", currentAgentName: "review" }
    seedSession("session-a", { parentID: "session-parent", model: { ...SESSION_MODEL, variant: "high" }, agent: "plan" })

    await replyInMainChat()

    expect(replyMethods()).toEqual(["form.reply"])
    expect(selectionPicks.settled).toEqual([])
  })

  test("an open subagent's own agent pick still applies, not the composer's (#6555)", async () => {
    mainSessionId = "session-a"
    configState = { currentProviderId: "google", currentModelId: "gemini", currentVariant: "max", currentAgentName: "review" }
    seedSession("session-a", { parentID: "session-parent", model: SESSION_MODEL, agent: "plan" })
    selectionPicks.agents.set("session-a", "build")

    await replyInMainChat()

    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({ agent: "build" })
    expect(selectionPicks.settled).toEqual([])
  })

  for (const placement of ["another directory's store", "the global cache"] as const) {
    test(`a child whose record sits only in ${placement} still answers on its own record (#6555)`, async () => {
      // The reply resolves a directory whose store exists but holds only
      // other sessions (the project-holds-worktree split), so the lookup must
      // widen instead of reading the miss as "this is the main chat".
      mainSessionId = "session-a"
      configState = { currentProviderId: "google", currentModelId: "gemini", currentVariant: "max" }
      const child: Session = { ...sessionFixture("session-a"), parentID: "session-parent", model: SESSION_MODEL, agent: "plan" }
      if (placement === "another directory's store") sessionRecords.set("session-a", child)
      else globalActiveSessions = [child]
      // SAFETY: the reply's directory store is read only for its session slice.
      directoryStateOverride = () => ({ session: [sessionFixture("session-other")] }) as State

      await replyInMainChat()

      expect(replyMethods()).toEqual(["form.reply"])
      expect(selectionPicks.settled).toEqual([])
    })
  }

  test("an unknown child reads its record from the server and keeps it (#6555)", async () => {
    mainSessionId = "session-a"
    configState = { currentProviderId: "google", currentModelId: "gemini", currentVariant: "max", currentAgentName: "review" }
    fetchedSessionRecords.set("session-a", {
      ...sessionFixture("session-a"),
      directory: "/owned/project",
      parentID: "session-parent",
      model: SESSION_MODEL,
      agent: "plan",
    })

    await replyInMainChat()

    expect(replyCalls.some((call) => call.method === "session.get")).toBe(true)
    expect(replyMethods()).toEqual(["form.reply"])
    expect(replyCalls.find((call) => call.method === "form.reply")?.params.directory).toBe("/owned/project")
  })

  test("a record an event inserts during the read wins over the older snapshot (#6555)", async () => {
    mainSessionId = "session-a"
    configState = { currentProviderId: "google", currentModelId: "gemini", currentAgentName: "review" }
    const snapshot: Session = { ...sessionFixture("session-a"), directory: "/owned/older", parentID: "session-parent", agent: "plan" }
    fetchedSessionRecords.set("session-a", snapshot)
    const live: Session = { ...snapshot, directory: "/owned/newer", title: "Newer title" }
    beforeSessionGetResolve = () => { globalActiveSessions = [live] }
    try {
      await replyInMainChat()
    } finally {
      beforeSessionGetResolve = null
    }

    expect(replyCalls.find((call) => call.method === "form.reply")?.params.directory).toBe("/owned/newer")
  })

  test("an unknown root reads its record from the server and answers with the composer (#6053)", async () => {
    mainSessionId = "session-a"
    configState = { currentProviderId: "openai", currentModelId: "gpt-6", currentAgentName: "build" }
    selectionPicks.models.set("session-a", { providerId: "openai", modelId: "gpt-6" })
    fetchedSessionRecords.set("session-a", {
      ...sessionFixture("session-a"),
      directory: "/owned/root",
      model: SESSION_MODEL,
      agent: "plan",
    })

    await replyInMainChat()

    expect(replyCalls.some((call) => call.method === "session.get")).toBe(true)
    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({
      model: { providerID: "openai", id: "gpt-6" },
      agent: "build",
    })
    expect(replyCalls.find((call) => call.method === "form.reply")?.params.directory).toBe("/owned/root")
  })

  test("an unknown review session reads its record from the server and gets composer semantics (#6555)", async () => {
    mainSessionId = "session-a"
    configState = { currentProviderId: "google", currentModelId: "gemini", currentVariant: "max", currentAgentName: "review" }
    selectionPicks.models.set("session-a", { providerId: "google", modelId: "gemini" })
    fetchedSessionRecords.set("session-a", {
      ...sessionFixture("session-a"),
      directory: "/owned/review",
      parentID: "session-parent",
      model: SESSION_MODEL,
      agent: "plan",
      metadata: { openchamber: { kind: "review", originalSessionID: "session-parent" } },
    })

    await replyInMainChat()

    expect(replyCalls.some((call) => call.method === "session.get")).toBe(true)
    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({
      model: { providerID: "google", id: "gemini", variant: "max" },
      agent: "review",
    })
    expect(replyCalls.find((call) => call.method === "form.reply")?.params.directory).toBe("/owned/review")
  })

  test("a failed record read sends nothing and leaves the form pending (#6555)", async () => {
    mainSessionId = "session-a"
    configState = { currentProviderId: "openai", currentModelId: "gpt-6" }
    const form = buildForm("q-1", "session-a")
    const store = createStore({}, { form: { "session-a": [form] } })

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    const error = await replyToForm("session-a", "q-1", { choice: true }).then(() => null, (caught: Error) => caught)

    // Every form caller gates on this helper: a record-read 404 classified as
    // form-not-found dismisses the card while the form stays pending (#6555).
    expect(error).toBeInstanceOf(Error)
    expect(isFormRequestNotFoundError(error)).toBe(false)
    expect(replyCalls.map((call) => call.method)).toEqual(["session.get"])
    expect(store.getState().form["session-a"]).toEqual([form])
  })

  test("a runtime change during the record read sends nothing and leaves the form pending (#6555)", async () => {
    const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() }
    switchRuntimeEndpoint({ apiBaseUrl: "http://form-fetch.test", runtimeKey: "form-fetch" })
    mainSessionId = "session-a"
    configState = { currentProviderId: "openai", currentModelId: "gpt-6" }
    fetchedSessionRecords.set("session-a", sessionFixture("session-a"))
    const form = buildForm("q-1", "session-a")
    const store = createStore({}, { form: { "session-a": [form] } })
    beforeSessionGetResolve = () => switchRuntimeEndpoint({ apiBaseUrl: "http://form-other.test", runtimeKey: "form-other" })

    try {
      const { setActionRefs, replyToForm } = await import("./session-actions")
      setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
      await expect(replyToForm("session-a", "q-1", { choice: true })).rejects.toThrow("runtime changed")

      expect(replyCalls.map((call) => call.method)).toEqual(["session.get"])
      expect(store.getState().form["session-a"]).toEqual([form])
    } finally {
      beforeSessionGetResolve = null
      switchRuntimeEndpoint(original)
    }
  })

  test("an open review session answers with the composer's selection despite parentID (#6555)", async () => {
    mainSessionId = "session-a"
    configState = { currentProviderId: "google", currentModelId: "gemini", currentVariant: "max", currentAgentName: "review" }
    selectionPicks.models.set("session-a", { providerId: "google", modelId: "gemini" })
    seedSession("session-a", {
      parentID: "session-parent",
      model: SESSION_MODEL,
      agent: "plan",
      metadata: { openchamber: { kind: "review", originalSessionID: "session-parent" } },
    })

    await replyInMainChat()

    expect(replyMethods()).toEqual(["selection.apply", "form.reply"])
    expect(replyCalls.find((call) => call.method === "selection.apply")?.params.selection).toEqual({
      model: { providerID: "google", id: "gemini", variant: "max" },
      agent: "review",
    })
  })

  test("an effort saved before a switch made elsewhere does not undo that switch", async () => {
    mainSessionId = "session-parent"
    seedSession("session-a", { model: { ...SESSION_MODEL, variant: "low" } })
    selectionPicks.efforts.set("session-a/build/anthropic/claude-3", "high")
    selectionPicks.switched = true

    await replyInMainChat()

    expect(replyCalls.map((call) => call.method)).toEqual(["form.reply"])
  })

  test("a location-scoped form is answered with no switch, on its owning directory", async () => {
    const form = buildForm("q-1", "global")
    const store = createStore({}, { form: { global: [form] } })
    mainSessionId = "global"
    configState = { currentProviderId: "openai", currentModelId: "gpt-6", currentAgentName: "build" }

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/somewhere/else")
    await replyToForm("global", "q-1", { choice: true })

    expect(replyCalls.map((call) => call.method)).toEqual(["form.reply"])
    expect(replyCalls[0]?.params.directory).toBe("/test/project")
  })

  for (const roundTrip of [false, true]) {
    test(`a runtime change during the switch stops the reply, return to original: ${roundTrip}`, async () => {
      const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() }
      const home = { apiBaseUrl: "http://form-home.test", runtimeKey: "form-home" }
      switchRuntimeEndpoint(home)
      mainSessionId = "session-a"
      seedSession("session-a")
      configState = { currentProviderId: "openai", currentModelId: "gpt-6" }
      const form = buildForm("q-1", "session-a")
      selectionPicks.models.set("session-a", { providerId: "openai", modelId: "gpt-6" })
      const store = createStore({}, { form: { "session-a": [form] } })
      let release = () => {}
      let started = () => {}
      const reachedSwitch = new Promise<void>((resolve) => { started = resolve })
      selectionApplyGate = () => {
        started()
        return new Promise<void>((resolve) => { release = resolve })
      }

      const { setActionRefs, replyToForm } = await import("./session-actions")
      setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
      const reply = replyToForm("session-a", "q-1", { choice: true })
      await reachedSwitch

      try {
        switchRuntimeEndpoint({ apiBaseUrl: "http://form-other.test", runtimeKey: "form-other" })
        if (roundTrip) switchRuntimeEndpoint(home)
        release()
        await expect(reply).rejects.toThrow("runtime changed")
      } finally {
        switchRuntimeEndpoint(original)
      }

      expect(replyMethods()).not.toContain("form.reply")
      expect(store.getState().form["session-a"]).toEqual([form])
      expect(selectionPicks.settled).toEqual([])
    })
  }

  test("a not-found answer from an old runtime cleans nothing up", async () => {
    const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() }
    switchRuntimeEndpoint({ apiBaseUrl: "http://form-home.test", runtimeKey: "form-home" })
    seedSession("session-a")
    const form = buildForm("q-1", "session-a")
    const store = createStore({}, { form: { "session-a": [form] } })
    formReplyError = Object.assign(new Error("FormNotFoundError"), { status: 404 })
    formReplyGate = () => switchRuntimeEndpoint({ apiBaseUrl: "http://form-other.test", runtimeKey: "form-other" })

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    try {
      await expect(replyToForm("session-a", "q-1", { choice: true })).rejects.toThrow("FormNotFoundError")
    } finally {
      formReplyGate = null
      switchRuntimeEndpoint(original)
    }

    expect(store.getState().form["session-a"]).toEqual([form])
  })
})

function archivedFixture(id: string): Session {
  return { ...sessionFixture(id), time: { created: 1, updated: 1, archived: 5 } }
}

function sessionFixture(id: string): Session {
  return {
    id,
    projectID: "project-1",
    directory: "/test/project",
    title: id,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }
}

describe("form dismissal clears pending state without the SSE echo (issues #2911, #2448)", () => {
  beforeEach(() => {
    replyCalls.length = 0
    formReplyError = null
    formCancelError = null
  })

  test("cancelForm clears the form from the child store on success", async () => {
    const form = buildForm("q-1", "session-a")
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: { "session-a": [form] },
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, cancelForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await cancelForm("session-a", "q-1")

    // The backend confirmed the rejection. The local pending state must be gone
    // even if the SSE `form.cancelled` event is lost (SSE gap), otherwise the
    // session stays in "waiting for answer" and the next task never renders
    // thinking/final response (issues #2911, #2448).
    expect(store.getState().form["session-a"]).toBe(undefined)
  })

  test("replyToForm clears the form from the child store on success", async () => {
    const form = buildForm("q-1", "session-a")
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: { "session-a": [form] },
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await replyToForm("session-a", "q-1", { choice: true })

    expect(store.getState().form["session-a"]).toBe(undefined)
  })

  for (const action of ["reply", "cancel"] as const) {
    test(`a late ${action} leaves a form that took the same id, and one replaced before the request is not sent to`, async () => {
      const next: FormRequest = { ...buildForm("q-1", "session-a"), title: "Another question" }
      sessionRecords.set("session-a", sessionFixture("session-a"))
      const { resetGlobalBlockingRequests, useGlobalBlockingRequestsStore } = await import("./global-blocking-requests")
      const { setActionRefs, cancelForm, replyToForm } = await import("./session-actions")
      const run = () => action === "reply" ? replyToForm("session-a", "q-1", { choice: true }) : cancelForm("session-a", "q-1")
      const seed = () => {
        const form = buildForm("q-1", "session-a")
        const store = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
        setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
        const index = (value: FormRequest) => useGlobalBlockingRequestsStore.setState({
          bySession: new Map([["session-a", { directory: "/test/project", permissions: [], forms: [value], pages: [] }]]),
        })
        index(form)
        const replace = () => {
          store.setState({ form: { "session-a": [next] } })
          index(next)
        }
        const kept = () => [store.getState().form["session-a"], useGlobalBlockingRequestsStore.getState().bySession.get("session-a")?.forms.map(({ title }) => title)]
        return { replace, kept }
      }
      const outcome = (promise: Promise<void>) => promise.then(() => "done", (error: Error) => error.message)
      try {
        for (const refusal of [null, Object.assign(new Error("settled"), { tag: "FormAlreadySettledError" })]) {
          formReplyError = formCancelError = refusal
          const { replace, kept } = seed()
          formReplyGate = replace
          expect(await outcome(run())).toBe(refusal ? "settled" : "done")
          expect(kept()).toEqual([[next], ["Another question"]])
        }
        formReplyGate = null
        formReplyError = formCancelError = null
        replyCalls.length = 0
        const { replace, kept } = seed()
        setConfigConnected(false)
        const waiting = outcome(run())
        replace()
        setConfigConnected(true)
        expect(await waiting).toContain("Form request not found")
        expect(replyCalls.filter(({ method }) => method.startsWith("form."))).toEqual([])
        expect(kept()).toEqual([[next], ["Another question"]])
      } finally {
        formReplyGate = null
        formReplyError = formCancelError = null
        setConfigConnected(true)
        resetGlobalBlockingRequests()
      }
    })
  }

  test("dismissOpenFormsForSession leaves the store cleared when the reject succeeds", async () => {
    const form = buildForm("q-root", "session-a")
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: { "session-a": [form] },
    })
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const { dismissed } = await dismissOpenFormsForSession("session-a")
    await flushBackgroundDismissals()

    expect(dismissed).toBe(true)
    // The optimistic clear already removed it before the round-trip; the
    // successful reject must not resurrect it.
    expect(store.getState().form["session-a"]).toBe(undefined)
  })

  test("reply/reject actions on an already-cleared store stay no-ops (SSE echo equivalent)", async () => {
    // A later (or duplicated) SSE echo for an already-cleared request must not
    // error or resurrect state — the reducer only removes when present.
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: {},
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))

    const { setActionRefs, cancelForm, replyToForm } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await replyToForm("session-a", "q-gone", { choice: true })
    await cancelForm("session-a", "q-gone")

    expect(store.getState().form["session-a"]).toBe(undefined)
  })
})

describe("blocking request reply routing and stale recovery (issue OPE-236)", () => {
  const materializationCalls: Array<{ directory: string; sessionID: string; messageID: string }> = []
  const enqueueMaterialization = (directory: string, sessionID: string, messageID: string) => {
    materializationCalls.push({ directory, sessionID, messageID })
  }

  beforeEach(() => {
    replyCalls.length = 0
    formReplyError = null
    formCancelError = null
    materializationCalls.length = 0
    // replyToForm reads the composer selection; an empty one keeps this suite
    // about routing rather than model switching.
    directoryStateOverride = null
    configState = { currentProviderId: "", currentModelId: "" }
    listedAgents = []
  })

  test("routes the form reply by the request's own session directory, not the containing store key", async () => {
    // The form was asked by a worktree session whose record lives in the
    // parent store (containment). The reply must be addressed to the session's
    // own server-confirmed directory — otherwise the server resolves the
    // parent instance, does not find the pending form, and answers
    // FormNotFoundError, leaving the session stuck on "asking for input".
    const form = buildForm("q-wt", "session-wt")
    const store = createStore({}, {
      session: [{ id: "session-wt", directory: "/test/project/wt" } as Session],
      form: { "session-wt": [form] },
    })
    // SAFETY: mirrors the session slice this store already holds.
    sessionRecords.set("session-wt", { id: "session-wt", directory: "/test/project/wt" } as Session)
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project", enqueueMaterialization)

    await replyToForm("session-wt", "q-wt", { choice: true })

    expect(replyCalls.filter((call) => call.method.endsWith(".reply") || call.method === "form.cancel").map((call) => call.params.directory)).toEqual(["/test/project/wt"])
    expect(replyCalls[0]?.params.directory).toBe("/test/project/wt")
    expect(replyCalls[0]?.params.formID).toBe("q-wt")
  })

  test("routes permission replies by the request's own session directory", async () => {
    const permission = buildPermission("perm-wt", "session-wt")
    const store = createStore(
      { "session-wt": [permission] },
      {
        session: [{ id: "session-wt", directory: "/test/project/wt" } as Session],
      },
    )
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project", enqueueMaterialization)

    await respondToPermission("session-wt", "perm-wt", "once")

    expect(replyCalls.filter((call) => call.method.endsWith(".reply") || call.method === "form.cancel").map((call) => call.params.directory)).toEqual(["/test/project/wt"])
    expect(replyCalls[0]?.params.directory).toBe("/test/project/wt")
    expect(replyCalls[0]?.params.requestID).toBe("perm-wt")
  })

  test("uses the asking session's store when another folder holds the same form ID", async () => {
    const form = buildForm("q-1", "session-a")
    const store = createStore({}, {
      session: [{ id: "session-a" } as Session],
      form: { "session-a": [form] },
    })
    // SAFETY: mirrors the session slice this store already holds.
    sessionRecords.set("session-a", { id: "session-a" } as Session)
    const other = createStore({}, {
      form: { "session-other": [buildForm("q-1", "session-other")] },
    })
    const childStores = createChildStores([["/other/project", other], ["/test/project", store]])

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project", enqueueMaterialization)

    await replyToForm("session-a", "q-1", { choice: true })

    expect(replyCalls.filter((call) => call.method.endsWith(".reply") || call.method === "form.cancel").map((call) => call.params.directory)).toEqual(["/test/project"])
    expect(replyCalls[0]?.params.directory).toBe("/test/project")
  })

  test("enqueues settled-running-tool tail recovery when the form reply is not found", async () => {
    const form = buildForm("q-stale", "session-a")
    const store = createStore({}, {
      session: [{ id: "session-a" } as Session],
      form: { "session-a": [form] },
      message: {
        "session-a": [{ id: "msg-1", sessionID: "session-a", role: "assistant", time: { created: 1 } } as Message],
      },
      part: {
        "msg-1": [{
          id: "prt-1",
          messageID: "msg-1",
          sessionID: "session-a",
          type: "tool",
          tool: "question",
          state: { status: "running" },
        } as Part],
      },
    })
    // SAFETY: mirrors the session slice this store already holds.
    sessionRecords.set("session-a", { id: "session-a" } as Session)
    const childStores = createChildStores([["/test/project", store]])
    formReplyError = Object.assign(new Error("form.reply failed (404): FormNotFoundError"), { status: 404 })

    const { setActionRefs, replyToForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project", enqueueMaterialization)

    let thrown: unknown
    try {
      await replyToForm("session-a", "q-stale", { choice: true })
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(Error)
    // The stale request is gone from the store and the trailing running tool
    // part is reconciled instead of leaving the UI stuck on "asking for input".
    expect(store.getState().form["session-a"]).toBe(undefined)
    expect(materializationCalls).toEqual([{ directory: "/test/project", sessionID: "session-a", messageID: "msg-1" }])
  })

  test("enqueues tail recovery on reject not-found but not on success", async () => {
    const form = buildForm("q-1", "session-a")
    const store = createStore({}, {
      session: [{ id: "session-a" } as Session],
      form: { "session-a": [form] },
      message: {
        "session-a": [{ id: "msg-1", sessionID: "session-a", role: "assistant", time: { created: 1 } } as Message],
      },
      part: {
        "msg-1": [{
          id: "prt-1",
          messageID: "msg-1",
          sessionID: "session-a",
          type: "tool",
          tool: "question",
          state: { status: "running" },
        } as Part],
      },
    })
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, cancelForm } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project", enqueueMaterialization)

    // Success: no recovery enqueued — the normal form.cancelled event flow clears state.
    await cancelForm("session-a", "q-1")
    expect(materializationCalls).toEqual([])

    // Not-found: the request is stale server-side; the tail must be reconciled.
    formCancelError = Object.assign(new Error("form.cancel failed (404): FormNotFoundError"), { status: 404 })
    const stale = buildForm("q-stale", "session-a")
    store.setState({ form: { "session-a": [stale] } })

    let thrown: unknown
    try {
      await cancelForm("session-a", "q-stale")
    } catch (error) {
      thrown = error
    }

    expect(thrown).toBeInstanceOf(Error)
    expect(store.getState().form["session-a"]).toBe(undefined)
    expect(materializationCalls).toEqual([{ directory: "/test/project", sessionID: "session-a", messageID: "msg-1" }])
  })
})

function buildForm(id: string, sessionId: string): FormRequest {
  return {
    id,
    sessionID: sessionId,
    title: "Choose an option",
    fields: [{ key: "choice", type: "boolean" }],
  }
}

function buildPermission(id: string, sessionId: string): PermissionRequest {
  return {
    id,
    sessionID: sessionId,
    action: "edit",
    resources: [],
    metadata: {},
  }
}

// A form linked to the tool call that posted it, as a deferred-question plugin and the question tool stamp it.
function buildLinkedForm(id: string, sessionId: string, messageID = "msg-tool"): FormRequest {
  return { ...buildForm(id, sessionId), metadata: { kind: "question", tool: { messageID, id: `call-${id}` } } }
}

function buildToolPart(formId: string, sessionId: string, status: ToolPart["state"]["status"], messageID = "msg-tool"): ToolPart {
  const part = (state: ToolPart["state"]): ToolPart => ({ id: `call-${formId}`, sessionID: sessionId, messageID, callID: `call-${formId}`, tool: "deferred_question", type: "tool", state })
  switch (status) {
    case "pending": return part({ status, input: {}, raw: "" })
    case "running": return part({ status, input: {}, time: { start: 1 } })
    case "completed": return part({ status, input: {}, output: "", time: { start: 1, end: 2 } })
    case "error": return part({ status, input: {}, error: "failed", time: { start: 1, end: 2 } })
  }
}

function messageWithParts(sessionId: string, messageID: string, parts: Part[]) {
  // SAFETY: the send path reads only the parts of this message.
  return { info: { id: messageID, sessionID: sessionId, role: "assistant" } as Message, parts }
}

const flushBackgroundDismissals = async () => {
  for (let i = 0; i < 12; i += 1) await Promise.resolve()
}

describe("dismissOpenFormsForSession", () => {
  beforeEach(() => {
    replyCalls.length = 0
    formReplyError = null
    formCancelError = null
    formCancelGate = null
    sessionMessageRead = null
    resetRecoverableQuestions()
  })

  test("returns false and rejects nothing when no forms are pending", async () => {
    const store = createStore({}, { session: [{ id: "session-a", time: { created: 1 } } as Session] })
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const { dismissed } = await dismissOpenFormsForSession("session-a")

    expect(dismissed).toBe(false)
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
  })

  test("cancels pending forms without a tool link in the whole session subtree (root + subagent child)", async () => {
    const rootForm = buildForm("q-root", "session-a")
    const childForm = buildForm("q-child", "session-child")
    const store = createStore({}, {
      session: [
        { id: "session-a", time: { created: 1 } } as Session,
        { id: "session-child", parentID: "session-a", time: { created: 2 } } as Session,
      ],
      form: {
        "session-a": [rootForm],
        "session-child": [childForm],
      },
    })
    const childStores = createChildStores([["/test/project", store]])

    // The sync index holds every store's records; this mock reads it from sessionRecords.
    for (const session of store.getState().session) sessionRecords.set(session.id, session)
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const { dismissed } = await dismissOpenFormsForSession("session-a")

    expect(dismissed).toBe(true)
    // Optimistic clear: the forms are removed from the local store so the
    // prompt disappears instantly, without waiting for the reject round-trip.
    expect(store.getState().form["session-a"]).toBe(undefined)
    expect(store.getState().form["session-child"]).toBe(undefined)
    await flushBackgroundDismissals()
    const rejectCalls = replyCalls.filter((call) => call.method === "form.cancel")
    expect(rejectCalls).toHaveLength(2)
    const rejectedIds = rejectCalls.map((call) => call.params.formID).sort()
    expect(rejectedIds).toEqual(["q-child", "q-root"])
  })

  test("swallows FormNotFoundError so a stranded form never blocks the send", async () => {
    const staleForm = buildForm("q-stale", "session-a")
    const store = createStore({}, {
      session: [{ id: "session-a", time: { created: 1 } } as Session],
      form: { "session-a": [staleForm] },
    })
    const childStores = createChildStores([["/test/project", store]])
    formCancelError = Object.assign(new Error("form.cancel failed (404): FormNotFoundError"), { status: 404 })

    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const { dismissed } = await dismissOpenFormsForSession("session-a")
    await flushBackgroundDismissals()

    expect(dismissed).toBe(true)
    const cancelCalls = replyCalls.filter((call) => call.method === "form.cancel")
    expect(cancelCalls).toHaveLength(1)
    expect(cancelCalls[0].params.formID).toBe("q-stale")
    // The stale entry is cleared from the store even though the server reported not-found.
    expect(store.getState().form["session-a"]).toBe(undefined)
  })

  test("puts the forms back when the cancel fails for another reason (#2448)", async () => {
    const rootForm = buildForm("q-root", "session-a")
    const childForm = buildForm("q-child", "session-child")
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: { "session-a": [rootForm] },
    })
    // The subagent's session lives in its own worktree store.
    const worktreeStore = createStore({}, {
      session: [{ ...sessionFixture("session-child"), parentID: "session-a" }],
      form: { "session-child": [childForm] },
    })
    const childStores = createChildStores([["/test/project", store], ["/test/project/wt", worktreeStore]])
    formCancelError = Object.assign(new Error("session.form.cancel failed (500): unexpected status"), { status: 500 })

    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const { dismissed } = await dismissOpenFormsForSession("session-a")
    await flushBackgroundDismissals()

    expect(dismissed).toBe(true)
    // The agent is still waiting on both forms, so each goes back to the store it came from.
    expect(store.getState().form["session-a"]).toEqual([rootForm])
    expect(store.getState().form["session-child"]).toBe(undefined)
    expect(worktreeStore.getState().form["session-child"]).toEqual([childForm])
    expect(worktreeStore.getState().form["session-a"]).toBe(undefined)
  })

  // #5391: a form whose tool call has ended does not hold the turn, so a send leaves it open.
  test("leaves a form open when its linked tool call completed or failed", async () => {
    for (const status of ["completed", "error"] as const) {
      replyCalls.length = 0
      const form = buildLinkedForm("q-done", "session-a")
      const store = createStore({}, {
        session: [sessionFixture("session-a")],
        form: { "session-a": [form] },
        part: { "msg-tool": [buildToolPart("q-done", "session-a", status)] },
      })
      const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
      setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

      expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(false)
      expect(store.getState().form["session-a"]).toEqual([form])
      expect(replyCalls.filter((call) => call.method === "form.cancel" || call.method === "session.message")).toHaveLength(0)
    }
  })

  test("cancels a form whose linked tool call is still pending or running", async () => {
    for (const status of ["pending", "running"] as const) {
      replyCalls.length = 0
      const form = buildLinkedForm("q-wait", "session-a")
      const store = createStore({}, {
        session: [sessionFixture("session-a")],
        form: { "session-a": [form] },
        part: { "msg-tool": [buildToolPart("q-wait", "session-a", status)] },
      })
      sessionRecords.set("session-a", sessionFixture("session-a"))
      const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
      setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

      expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(true)
      await flushBackgroundDismissals()
      expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.formID)).toEqual(["q-wait"])
      expect(store.getState().form["session-a"]).toBe(undefined)
    }
  })

  test("in a mixed session, cancels only the form that holds the turn", async () => {
    const released = buildLinkedForm("q-done", "session-a")
    const holding = buildLinkedForm("q-wait", "session-a")
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: { "session-a": [released, holding] },
      part: { "msg-tool": [buildToolPart("q-done", "session-a", "completed"), buildToolPart("q-wait", "session-a", "running")] },
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(true)
    await flushBackgroundDismissals()
    expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.formID)).toEqual(["q-wait"])
    expect(store.getState().form["session-a"]).toEqual([released])
  })

  test("cancels a form with a malformed tool link as before", async () => {
    const form: FormRequest = { ...buildForm("q-bad", "session-a"), metadata: { tool: { messageID: "msg-tool" } } }
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: { "session-a": [form] },
      part: { "msg-tool": [buildToolPart("q-bad", "session-a", "completed")] },
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(true)
    await flushBackgroundDismissals()
    expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.formID)).toEqual(["q-bad"])
    expect(replyCalls.filter((call) => call.method === "session.message")).toHaveLength(0)
  })

  test("leaves a subagent's form open when its tool call has ended", async () => {
    const childForm = buildLinkedForm("q-child", "session-child", "msg-child")
    const store = createStore({}, {
      session: [sessionFixture("session-a"), { ...sessionFixture("session-child"), parentID: "session-a" }],
      form: { "session-child": [childForm] },
      part: { "msg-child": [buildToolPart("q-child", "session-child", "completed", "msg-child")] },
    })
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(false)
    expect(store.getState().form["session-child"]).toEqual([childForm])
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
  })

  test("reads an unloaded tool call once, and a completed one leaves the form open for the composer too", async () => {
    const form = buildLinkedForm("q-old", "session-a")
    // The question's message lies before the loaded window: no parts for it.
    const store = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    sessionMessageRead = (sessionID, messageID) => messageWithParts(sessionID, messageID, [buildToolPart("q-old", sessionID, "completed")])
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    const { formTurnHold } = await import("./recoverable-questions")
    expect(formTurnHold(form, store.getState().part, useRecoverableQuestionsStore.getState().releasedForms)).toBe("unknown")

    expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(false)
    expect(replyCalls.filter((call) => call.method === "session.message")).toEqual([
      { method: "session.message", params: { sessionID: "session-a", messageID: "msg-tool", directory: "/test/project" } },
    ])
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    expect(store.getState().form["session-a"]).toEqual([form])
    // The part is still not in the store, yet the composer's phase reads the read's answer.
    expect(formTurnHold(form, store.getState().part, useRecoverableQuestionsStore.getState().releasedForms)).toBe("released")

    // A second send needs no second read.
    replyCalls.length = 0
    expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(false)
    expect(replyCalls).toHaveLength(0)
  })

  test("cancels an unloaded form when the read shows it running, misses the part, or fails", async () => {
    const reads: Array<[string, typeof sessionMessageRead]> = [
      ["running", (sessionID, messageID) => messageWithParts(sessionID, messageID, [buildToolPart("q-old", sessionID, "running")])],
      ["missing part", (sessionID, messageID) => messageWithParts(sessionID, messageID, [])],
      ["failed read", null],
    ]
    for (const [, read] of reads) {
      replyCalls.length = 0
      resetRecoverableQuestions()
      sessionMessageRead = read
      const form = buildLinkedForm("q-old", "session-a")
      const store = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
      sessionRecords.set("session-a", sessionFixture("session-a"))
      const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
      setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

      expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(true)
      await flushBackgroundDismissals()
      expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.formID)).toEqual(["q-old"])
      expect(store.getState().form["session-a"]).toBe(undefined)
      expect(useRecoverableQuestionsStore.getState().releasedForms.size).toBe(0)
    }
  })

  // One verdict per form across every store holding a copy (#5391 review).
  test("a stale running copy in another store does not cancel a form whose tool call completed", async () => {
    const form = buildLinkedForm("q-dup", "session-a")
    const fresh = createStore({}, {
      session: [sessionFixture("session-a")], form: { "session-a": [form] },
      part: { "msg-tool": [buildToolPart("q-dup", "session-a", "completed")] },
    })
    const stale = createStore({}, {
      session: [sessionFixture("session-a")], form: { "session-a": [form] },
      part: { "msg-tool": [buildToolPart("q-dup", "session-a", "running")] },
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", stale], ["/test/project/wt", fresh]]), () => "/test/project")

    expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(false)
    expect(replyCalls.filter((call) => call.method === "form.cancel" || call.method === "session.message")).toHaveLength(0)
    expect(fresh.getState().form["session-a"]).toEqual([form])
    expect(stale.getState().form["session-a"]).toEqual([form])
  })

  test("duplicate unloaded copies share one read, so a second, failing read cannot cancel a released form", async () => {
    const form = buildLinkedForm("q-dup", "session-a")
    const first = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    const second = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    let reads = 0
    sessionMessageRead = (sessionID, messageID) => {
      if (++reads > 1) throw new Error("simulated transport failure")
      return messageWithParts(sessionID, messageID, [buildToolPart("q-dup", sessionID, "completed")])
    }
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", first], ["/test/project/wt", second]]), () => "/test/project")

    expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(false)
    expect(reads).toBe(1)
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    expect(first.getState().form["session-a"]).toEqual([form])
    expect(second.getState().form["session-a"]).toEqual([form])
  })

  test("two racing sends share the read: a later failing read cannot cancel what the first read released", async () => {
    const form = buildLinkedForm("q-race", "session-a")
    const store = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    let answer: (value: { info: Message; parts: Part[] }) => void = () => {}
    let reads = 0
    sessionMessageRead = () => {
      if (++reads > 1) return Promise.reject(new Error("simulated transport failure"))
      return new Promise((resolve) => { answer = resolve })
    }
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    const sendA = dismissOpenFormsForSession("session-a")
    const sendB = dismissOpenFormsForSession("session-a")
    await new Promise((resolve) => setTimeout(resolve, 0))
    answer(messageWithParts("session-a", "msg-tool", [buildToolPart("q-race", "session-a", "completed")]))
    expect((await sendA).dismissed).toBe(false)
    expect((await sendB).dismissed).toBe(false)
    expect(reads).toBe(1)
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    expect(store.getState().form["session-a"]).toEqual([form])
  })

  test("a failed read does not cancel a form another copy showed completed meanwhile", async () => {
    const form = buildLinkedForm("q-late", "session-a")
    const unloaded = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    const other = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    sessionMessageRead = () => {
      // The tool call's completion reaches the other store while the read is out.
      other.setState((state) => ({ part: { ...state.part, "msg-tool": [buildToolPart("q-late", "session-a", "completed")] } }))
      throw new Error("simulated transport failure")
    }
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", unloaded], ["/test/project/wt", other]]), () => "/test/project")

    expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(false)
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    expect(unloaded.getState().form["session-a"]).toEqual([form])
  })

  test("a runtime switch during a read stops the dismissal: nothing is removed or cancelled, on either runtime", async () => {
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    for (const outcome of ["failed", "completed"] as const) {
      replyCalls.length = 0
      resetRecoverableQuestions()
      switchRuntimeEndpoint({ apiBaseUrl: "http://forms-old.test", runtimeKey: `forms-old-${outcome}` })
      const unloaded = buildLinkedForm("q-old", "session-a")
      // A form that holds its turn and needs no read is spared as well.
      const holding = buildLinkedForm("q-wait", "session-a")
      const forms = () => ({ "session-a": [unloaded, holding] })
      const parts = () => ({ "msg-tool": [buildToolPart("q-wait", "session-a", "running")] })
      const oldStore = createStore({}, { session: [sessionFixture("session-a")], form: forms(), part: parts() })
      const newStore = createStore({}, { session: [sessionFixture("session-a")], form: forms(), part: parts() })
      sessionRecords.set("session-a", sessionFixture("session-a"))
      const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
      setActionRefs(createChildStores([["/test/project", oldStore]]), () => "/test/project")
      sessionMessageRead = (sessionID, messageID) => {
        switchRuntimeEndpoint({ apiBaseUrl: "http://forms-new.test", runtimeKey: `forms-new-${outcome}` })
        setActionRefs(createChildStores([["/test/project", newStore]]), () => "/test/project")
        if (outcome === "failed") throw new Error("simulated transport failure")
        return messageWithParts(sessionID, messageID, [buildToolPart("q-old", sessionID, "completed")])
      }

      expect((await dismissOpenFormsForSession("session-a")).dismissed).toBe(false)
      expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
      expect(oldStore.getState().form["session-a"]).toEqual([unloaded, holding])
      expect(newStore.getState().form["session-a"]).toEqual([unloaded, holding])
      expect(useRecoverableQuestionsStore.getState().releasedForms.size).toBe(0)
    }
  })

  test("a read from before a switch away and back is not shared: the send reads again on its own runtime", async () => {
    const { switchRuntimeEndpoint } = await import("../lib/runtime-switch")
    switchRuntimeEndpoint({ apiBaseUrl: "http://forms-a.test", runtimeKey: "forms-aba-a" })
    const form = buildLinkedForm("q-aba", "session-a")
    const oldStore = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    const reloadedStore = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    const answers: Array<(value: { info: Message; parts: Part[] }) => void> = []
    sessionMessageRead = () => new Promise((resolve) => { answers.push(resolve) })
    const { setActionRefs, dismissOpenFormsForSession, readUnloadedFormToolLinks } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", oldStore]]), () => "/test/project")

    readUnloadedFormToolLinks("session-a")
    await new Promise((resolve) => setTimeout(resolve, 0))
    switchRuntimeEndpoint({ apiBaseUrl: "http://forms-b.test", runtimeKey: "forms-aba-b" })
    resetRecoverableQuestions()
    switchRuntimeEndpoint({ apiBaseUrl: "http://forms-a.test", runtimeKey: "forms-aba-a" })
    resetRecoverableQuestions()
    setActionRefs(createChildStores([["/test/project", reloadedStore]]), () => "/test/project")
    const send = dismissOpenFormsForSession("session-a")
    await new Promise((resolve) => setTimeout(resolve, 0))
    // Both reads find the call completed; only the send's own read may count.
    const completed = messageWithParts("session-a", "msg-tool", [buildToolPart("q-aba", "session-a", "completed")])
    for (const answer of answers) answer(completed)
    expect((await send).dismissed).toBe(false)
    expect(answers).toHaveLength(2)
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    expect(reloadedStore.getState().form["session-a"]).toEqual([form])
  })

  test("a read that finishes after its form closed records nothing", async () => {
    const form = buildLinkedForm("q-closed", "session-a")
    const store = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    let answer: (value: { info: Message; parts: Part[] }) => void = () => {}
    sessionMessageRead = () => new Promise((resolve) => { answer = resolve })
    const { setActionRefs, readUnloadedFormToolLinks } = await import("./session-actions")
    const { applyRecoverableQuestionEvents } = await import("./recoverable-questions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    readUnloadedFormToolLinks("session-a")
    await new Promise((resolve) => setTimeout(resolve, 0))
    store.setState({ form: { "session-a": [] } })
    applyRecoverableQuestionEvents("/test/project", [{ type: "form.settled", properties: { sessionID: "session-a", formID: "q-closed", disposition: "replied" } }])
    answer(messageWithParts("session-a", "msg-tool", [buildToolPart("q-closed", "session-a", "completed")]))
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(useRecoverableQuestionsStore.getState().releasedForms.size).toBe(0)
  })

  for (const childStatus of ["running", "completed"] as const) {
    test(`a child form with the parent's form id is its own form (child ${childStatus})`, async () => {
      const parent = sessionFixture("session-parent")
      const child = { ...sessionFixture("session-child"), parentID: parent.id }
      const parentForm = buildLinkedForm("q-shared", parent.id, "msg-parent")
      const childForm = buildLinkedForm("q-shared", child.id, "msg-child")
      const parentStore = createStore({}, {
        session: [parent], form: { [parent.id]: [parentForm] },
        part: { "msg-parent": [buildToolPart("q-shared", parent.id, "running", "msg-parent")] },
      })
      const childStore = createStore({}, {
        session: [child], form: { [child.id]: [childForm] },
        part: { "msg-child": [buildToolPart("q-shared", child.id, childStatus, "msg-child")] },
      })
      sessionRecords.set(parent.id, parent)
      sessionRecords.set(child.id, child)
      const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
      setActionRefs(createChildStores([["/test/project", parentStore], ["/test/project/child", childStore]]), () => "/test/project")

      expect((await dismissOpenFormsForSession(parent.id)).dismissed).toBe(true)
      await flushBackgroundDismissals()
      const cancelled = replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.sessionID)
      expect(parentStore.getState().form[parent.id]).toBeUndefined()
      if (childStatus === "running") {
        expect(cancelled.sort()).toEqual([child.id, parent.id].sort())
        expect(childStore.getState().form[child.id]).toBeUndefined()
      } else {
        // The parent's cancel and its store cleanup leave the child's open question alone.
        expect(cancelled).toEqual([parent.id])
        expect(childStore.getState().form[child.id]).toEqual([childForm])
      }
    })
  }

  test("the composer's read of an unloaded call settles the first send: no second read, nothing cancelled", async () => {
    const form = buildLinkedForm("q-first", "session-a")
    const store = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [form] } })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    let answer: (value: { info: Message; parts: Part[] }) => void = () => {}
    sessionMessageRead = () => new Promise((resolve) => { answer = resolve })
    const { setActionRefs, dismissOpenFormsForSession, readUnloadedFormToolLinks } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    // useSessionActivity starts the read when it sees the form, before any send.
    readUnloadedFormToolLinks("session-a")
    await new Promise((resolve) => setTimeout(resolve, 0))
    // A send while that read is out waits for it instead of reading again.
    const send = dismissOpenFormsForSession("session-a")
    answer(messageWithParts("session-a", "msg-tool", [buildToolPart("q-first", "session-a", "completed")]))
    expect((await send).dismissed).toBe(false)
    expect(replyCalls.filter((call) => call.method === "session.message")).toHaveLength(1)
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    const { formTurnHold } = await import("./recoverable-questions")
    expect(formTurnHold(form, store.getState().part, useRecoverableQuestionsStore.getState().releasedForms)).toBe("released")
  })

  // #5391: the session's own waiting question gives way to the message and stays open until the send resolves.
  test("with deferQuestions, leaves the session's own waiting question in place and returns it", async () => {
    const question = buildLinkedForm("q-ask", "session-a")
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: { "session-a": [question] },
      part: { "msg-tool": [{ ...buildToolPart("q-ask", "session-a", "running"), tool: "question" }] },
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    expect(await dismissOpenFormsForSession("session-a", { deferQuestions: true })).toEqual({ dismissed: false, deferred: [question] })
    expect(store.getState().form["session-a"]).toEqual([question])
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)

    // Without the option (a shell command) the same question is cancelled as before.
    expect(await dismissOpenFormsForSession("session-a")).toEqual({ dismissed: true, deferred: [] })
    await flushBackgroundDismissals()
    expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.formID)).toEqual(["q-ask"])
  })

  test("with deferQuestions, a question whose call only a server read shows waiting is deferred too", async () => {
    const question = buildLinkedForm("q-ask", "session-a")
    // Forms can load before the message history: no part in the store.
    const store = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [question] } })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    sessionMessageRead = (sessionID, messageID) => messageWithParts(sessionID, messageID, [{ ...buildToolPart("q-ask", sessionID, "running"), tool: "question" }])
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    expect(await dismissOpenFormsForSession("session-a", { deferQuestions: true })).toEqual({ dismissed: false, deferred: [question] })
    expect(store.getState().form["session-a"]).toEqual([question])
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)

    // A running call of another tool is no question to defer: cancelled as before.
    sessionMessageRead = (sessionID, messageID) => messageWithParts(sessionID, messageID, [buildToolPart("q-ask", sessionID, "running")])
    expect(await dismissOpenFormsForSession("session-a", { deferQuestions: true })).toEqual({ dismissed: true, deferred: [] })
    await flushBackgroundDismissals()
  })

  test("with deferQuestions, a subagent's question and a form without a question call are cancelled as before", async () => {
    const question = buildLinkedForm("q-ask", "session-a")
    const childQuestion = buildLinkedForm("q-child", "session-child", "msg-child")
    const consent: FormRequest = { ...buildForm("q-consent", "session-a"), metadata: { kind: "websearch.provider" } }
    const store = createStore({}, {
      session: [sessionFixture("session-a"), { ...sessionFixture("session-child"), parentID: "session-a" }],
      form: { "session-a": [question, consent], "session-child": [childQuestion] },
      part: {
        "msg-tool": [{ ...buildToolPart("q-ask", "session-a", "running"), tool: "question" }],
        "msg-child": [{ ...buildToolPart("q-child", "session-child", "running", "msg-child"), tool: "question" }],
      },
    })
    for (const session of store.getState().session) sessionRecords.set(session.id, session)
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    expect(await dismissOpenFormsForSession("session-a", { deferQuestions: true })).toEqual({ dismissed: true, deferred: [question] })
    await flushBackgroundDismissals()
    expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.formID).sort()).toEqual(["q-child", "q-consent"])
    expect(store.getState().form["session-a"]).toEqual([question])
    expect(store.getState().form["session-child"]).toBe(undefined)
  })

  test("leaves ownWork worker, worker grandchild, and workflow-agent forms open on parent send", async () => {
    const workerForm = buildForm("q-worker", "session-worker")
    const grandchildForm = buildForm("q-grandchild", "session-worker-sub")
    const workflowForm = buildForm("q-workflow", "session-workflow")
    const store = createStore({}, {
      session: [
        sessionFixture("session-a"),
        {
          ...sessionFixture("session-worker"),
          parentID: "session-a",
          metadata: { openchamber: { kind: "operator-child", parentID: "session-a" } },
        },
        { ...sessionFixture("session-worker-sub"), parentID: "session-worker" },
        {
          ...sessionFixture("session-workflow"),
          parentID: "session-a",
          metadata: { openchamber: { kind: "workflow-agent", parentID: "session-a" } },
        },
      ],
      form: {
        "session-worker": [workerForm],
        "session-worker-sub": [grandchildForm],
        "session-workflow": [workflowForm],
      },
    })
    for (const session of store.getState().session) sessionRecords.set(session.id, session)
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    expect(await dismissOpenFormsForSession("session-a")).toEqual({ dismissed: false, deferred: [] })
    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    expect(store.getState().form["session-worker"]).toEqual([workerForm])
    expect(store.getState().form["session-worker-sub"]).toEqual([grandchildForm])
    expect(store.getState().form["session-workflow"]).toEqual([workflowForm])
  })

  test("resolves immediately while form.cancel is still pending, and restores the form if that cancel later fails with 500", async () => {
    const form = buildForm("q-slow", "session-a")
    const store = createStore({}, {
      session: [sessionFixture("session-a")],
      form: { "session-a": [form] },
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    let releaseCancel!: () => void
    formCancelGate = new Promise<void>((resolve) => { releaseCancel = resolve })
    formCancelError = Object.assign(new Error("session.form.cancel failed (500): unexpected status"), { status: 500 })

    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    const originalError = console.error
    console.error = () => {}
    let resolved: { dismissed: boolean; deferred: readonly FormRequest[] } | undefined
    const pending = dismissOpenFormsForSession("session-a").then((value) => { resolved = value })
    try {
      await flushBackgroundDismissals()

      expect(resolved).toEqual({ dismissed: true, deferred: [] })
      expect(store.getState().form["session-a"]).toBe(undefined)
      expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params.formID)).toEqual(["q-slow"])

      releaseCancel()
      await flushBackgroundDismissals()

      expect(store.getState().form["session-a"]).toEqual([form])
    } finally {
      releaseCancel()
      formCancelGate = null
      await pending
      await flushBackgroundDismissals()
      console.error = originalError
    }
  })
})

describe("deferQuestionsAfterSend", () => {
  const question = buildLinkedForm("q-ask", "session-a")
  const promptToSessionA = { route: "prompt", sessionId: "session-a" } as const
  const questionStore = () => createStore({}, {
    session: [sessionFixture("session-a")],
    form: { "session-a": [question] },
  })

  beforeEach(() => {
    replyCalls.length = 0
    formCancelError = null
    resetRecoverableQuestions()
    noteQuestionFormSnapshot("/test/project", [question])
    sessionRecords.set("session-a", sessionFixture("session-a"))
  })

  test("cancels with the note and keeps the question recoverable", async () => {
    const store = questionStore()
    const { setActionRefs, deferQuestionsAfterSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await deferQuestionsAfterSend([question], promptToSessionA)

    expect(replyCalls.filter((call) => call.method === "form.cancel").map((call) => call.params)).toEqual([
      { sessionID: "session-a", formID: "q-ask", directory: "/test/project", message: DEFERRED_QUESTION_NOTE },
    ])
    expect(store.getState().form["session-a"]).toBe(undefined)
    // A local dismissal would veto the card; a deferral must not.
    expect(useRecoverableQuestionsStore.getState().outcomes.has("session-a\u0000q-ask")).toBe(false)
  })

  test("a failed cancel leaves the question pending", async () => {
    const store = questionStore()
    formCancelError = Object.assign(new Error("session.form.cancel failed (500): unexpected status"), { status: 500 })
    const { setActionRefs, deferQuestionsAfterSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await deferQuestionsAfterSend([question], promptToSessionA)

    expect(store.getState().form["session-a"]).toEqual([question])
    expect(useRecoverableQuestionsStore.getState().outcomes.has("session-a\u0000q-ask")).toBe(false)
  })

  // Only a plain prompt to the question's own session is the message the note announces.
  test("after a command, a shell command or a send elsewhere the question stays pending", async () => {
    const store = questionStore()
    const { setActionRefs, deferQuestionsAfterSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    for (const sent of [
      { route: "command", sessionId: "session-a" },
      { route: "shell", sessionId: "session-a" },
      { route: "prompt", sessionId: "session-b" },
      undefined,
    ] as const) {
      await deferQuestionsAfterSend([question], sent)
    }

    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(0)
    expect(store.getState().form["session-a"]).toEqual([question])
  })

  test("a question another page answered meanwhile (409 FormAlreadySettledError) is removed; another 409 leaves it", async () => {
    const store = questionStore()
    const { setActionRefs, deferQuestionsAfterSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    // Shaped as client.ts normalizeOpencodeError builds it from OpenCode 2.3.0's tagged body.
    formCancelError = Object.assign(new Error("session.form.cancel failed (409): SessionBusyError"), { status: 409, tag: "SessionBusyError" })
    await deferQuestionsAfterSend([question], promptToSessionA)
    expect(store.getState().form["session-a"]).toEqual([question])

    formCancelError = Object.assign(new Error("session.form.cancel failed (409): Form already settled: q-ask"), {
      status: 409, tag: "FormAlreadySettledError", detail: "Form already settled: q-ask",
    })
    await deferQuestionsAfterSend([question], promptToSessionA)
    expect(store.getState().form["session-a"]).toBe(undefined)
  })

  test("a question that settled meanwhile is removed without an error", async () => {
    const store = questionStore()
    formCancelError = Object.assign(new Error("form.cancel failed (404): FormNotFoundError"), { status: 404 })
    const { setActionRefs, deferQuestionsAfterSend } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    await deferQuestionsAfterSend([question], promptToSessionA)

    expect(store.getState().form["session-a"]).toBe(undefined)
  })
})

describe("dismissPermission not-found handling", () => {
  beforeEach(() => {
    replyCalls.length = 0
    permissionReplyError = null
  })

  test("clears the stale permission and rethrows on PermissionNotFoundError", async () => {
    const permission = buildPermission("perm-stale", "session-a")
    const store = createStore({ "session-a": [permission] })
    const childStores = createChildStores([["/test/project", store]])
    permissionReplyError = Object.assign(new Error("permission.reply failed (404): PermissionNotFoundError"), { status: 404 })

    const { setActionRefs, dismissPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await expect(dismissPermission("session-a", "perm-stale")).rejects.toThrow()
    expect(replyCalls.filter((call) => call.method === "permission.reply")).toHaveLength(1)
    // The stale entry is cleared from the store even though the server reported not-found.
    expect(store.getState().permission["session-a"]).toBe(undefined)
  })

  test("does not clear the store on a non-not-found failure (rethrow only)", async () => {
    const permission = buildPermission("perm-500", "session-a")
    const store = createStore({ "session-a": [permission] })
    const childStores = createChildStores([["/test/project", store]])
    permissionReplyError = Object.assign(new Error("permission.reply failed (500)"), { status: 500 })

    const { setActionRefs, dismissPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await expect(dismissPermission("session-a", "perm-500")).rejects.toThrow()
    // A non-not-found failure leaves store reconciliation to the next server event.
    expect(store.getState().permission["session-a"]).toHaveLength(1)
  })

  test("an allow on a permission the server no longer has clears the card", async () => {
    const permission = buildPermission("perm-stale", "session-a")
    const store = createStore({ "session-a": [permission] })
    const childStores = createChildStores([["/test/project", store]])
    permissionReplyError = Object.assign(new Error("permission.reply failed (404): PermissionNotFoundError"), { status: 404 })

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await expect(respondToPermission("session-a", "perm-stale", "once")).rejects.toThrow()
    expect(store.getState().permission["session-a"]).toBe(undefined)
  })

  test("an allow that fails for another reason keeps the card", async () => {
    const permission = buildPermission("perm-500", "session-a")
    const store = createStore({ "session-a": [permission] })
    const childStores = createChildStores([["/test/project", store]])
    permissionReplyError = Object.assign(new Error("permission.reply failed (500)"), { status: 500 })

    const { setActionRefs, respondToPermission } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    await expect(respondToPermission("session-a", "perm-500", "once")).rejects.toThrow()
    expect(store.getState().permission["session-a"]).toHaveLength(1)
  })
})

describe("dismissOpenPermissionsForSession", () => {
  beforeEach(() => {
    replyCalls.length = 0
    permissionReplyError = null
    permissionReplyGate = null
  })

  test("sending dismisses recovered requests behind a cold ancestor in another directory", async () => {
    const previousSessions = globalActiveSessions
    const previousProjects = useProjectsStore.getState().projects
    const parent = { ...sessionFixture("cold-root"), directory: "/test/project" }
    const middle = { ...sessionFixture("cold-middle"), directory: "/cold/middle", parentID: parent.id }
    const child = { ...sessionFixture("cold-child"), directory: "/cold/child", parentID: middle.id }
    const worker = {
      ...sessionFixture("cold-worker"), directory: child.directory, parentID: middle.id,
      metadata: { openchamber: { kind: "operator-child", parentID: middle.id } },
    }
    const workerChild = { ...sessionFixture("cold-worker-child"), directory: child.directory, parentID: worker.id }
    const form = buildForm("question", child.id)
    const permission = buildPermission("allow", child.id)
    const workerForm = buildForm("worker-question", workerChild.id)
    const workerPermission = buildPermission("worker-allow", workerChild.id)
    const locationForm = buildForm("elicitation", "global")
    const parentStore = createStore({}, { session: [parent] })
    const childStore = createStore({ [child.id]: [permission], [workerChild.id]: [workerPermission] }, {
      session: [],
      form: { [child.id]: [form], [workerChild.id]: [workerForm], global: [locationForm] },
    })
    const { setActionRefs, dismissOpenFormsForSession, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([[parent.directory, parentStore], [child.directory, childStore]]), () => parent.directory)
    globalActiveSessions = [parent, middle, child, worker, workerChild]
    useProjectsStore.setState({ projects: [{ id: "cold-child-project", path: child.directory, addedAt: 1 }] })
    try {
      expect(await dismissOpenFormsForSession(parent.id)).toEqual({ dismissed: true, deferred: [] })
      await flushBackgroundDismissals()
      expect(await dismissOpenPermissionsForSession(parent.id)).toBe(true)
      await flushBackgroundDismissals()
      expect(replyCalls.map((call) => [call.method, call.params.sessionID, call.params.directory])).toEqual([
        ["form.cancel", child.id, child.directory],
        ["permission.reply", child.id, child.directory],
      ])
      expect(childStore.getState().form).toEqual({ [workerChild.id]: [workerForm], global: [locationForm] })
      expect(childStore.getState().permission).toEqual({ [workerChild.id]: [workerPermission] })
    } finally {
      globalActiveSessions = previousSessions
      useProjectsStore.setState({ projects: previousProjects })
    }
  })

  test("rejecting on send leaves a different session's same-ID permission answerable", async () => {
    const first = sessionFixture("asking-first")
    const second = { ...sessionFixture("asking-second"), directory: "/other/project" }
    const firstPermission = buildPermission("same", first.id)
    const secondPermission = buildPermission("same", second.id)
    const firstStore = createStore({ [first.id]: [firstPermission] }, { session: [first] })
    const secondStore = createStore({ [second.id]: [secondPermission] }, { session: [second] })
    sessionRecords.set(first.id, first)
    sessionRecords.set(second.id, second)
    const { setActionRefs, dismissOpenPermissionsForSession, respondToPermission } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", firstStore], [second.directory, secondStore]]), () => "/test/project")
    try {
      expect(await dismissOpenPermissionsForSession(first.id)).toBe(true)
      expect(firstStore.getState().permission[first.id]).toBeUndefined()
      expect(secondStore.getState().permission[second.id]).toEqual([secondPermission])
      await flushBackgroundDismissals()
      await respondToPermission(second.id, secondPermission.id, "once")
      expect(replyCalls.map((call) => [call.params.sessionID, call.params.requestID, call.params.reply])).toEqual([
        [first.id, "same", "reject"],
        [second.id, "same", "once"],
      ])
    } finally {
      sessionRecords.delete(first.id)
      sessionRecords.delete(second.id)
    }
  })

  test("returns false and rejects nothing when no permissions are pending", async () => {
    const store = createStore({}, { session: [{ id: "session-a", time: { created: 1 } } as Session] })
    const childStores = createChildStores([["/test/project", store]])

    const { setActionRefs, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const dismissed = await dismissOpenPermissionsForSession("session-a")

    expect(dismissed).toBe(false)
    expect(replyCalls.filter((call) => call.method === "permission.reply")).toHaveLength(0)
  })

  test("rejects every pending permission in the session subtree (root + subagent child)", async () => {
    const rootPermission = buildPermission("perm-root", "session-a")
    const childPermission = buildPermission("perm-child", "session-child")
    const store = createStore({
      "session-a": [rootPermission],
      "session-child": [childPermission],
    }, {
      session: [
        { id: "session-a", time: { created: 1 } } as Session,
        { id: "session-child", parentID: "session-a", time: { created: 2 } } as Session,
      ],
    })
    const childStores = createChildStores([["/test/project", store]])

    // The sync index holds every store's records; this mock reads it from sessionRecords.
    for (const session of store.getState().session) sessionRecords.set(session.id, session)
    const { setActionRefs, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const dismissed = await dismissOpenPermissionsForSession("session-a")

    expect(dismissed).toBe(true)
    // Optimistic clear: the permissions are removed from the local store so the
    // prompt disappears instantly, without waiting for the reject round-trip.
    expect(store.getState().permission["session-a"]).toBe(undefined)
    expect(store.getState().permission["session-child"]).toBe(undefined)
    await flushBackgroundDismissals()
    const replyCallsForPermissions = replyCalls.filter((call) => call.method === "permission.reply")
    expect(replyCallsForPermissions).toHaveLength(2)
    const rejectedIds = replyCallsForPermissions.map((call) => call.params.requestID).sort()
    expect(rejectedIds).toEqual(["perm-child", "perm-root"])
    expect(replyCallsForPermissions.every((call) => call.params.reply === "reject")).toBe(true)
  })

  test("swallows PermissionNotFoundError so a stranded permission never blocks the send", async () => {
    const stalePermission = buildPermission("perm-stale", "session-a")
    const store = createStore({ "session-a": [stalePermission] }, {
      session: [{ id: "session-a", time: { created: 1 } } as Session],
    })
    const childStores = createChildStores([["/test/project", store]])
    permissionReplyError = Object.assign(new Error("permission.reply failed (404): PermissionNotFoundError"), { status: 404 })

    const { setActionRefs, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const dismissed = await dismissOpenPermissionsForSession("session-a")
    await flushBackgroundDismissals()

    expect(dismissed).toBe(true)
    const replyCallsForPermissions = replyCalls.filter((call) => call.method === "permission.reply")
    expect(replyCallsForPermissions).toHaveLength(1)
    expect(replyCallsForPermissions[0].params.requestID).toBe("perm-stale")
    // The stale entry is cleared from the store even though the server reported not-found.
    expect(store.getState().permission["session-a"]).toBe(undefined)
  })

  test("swallows and logs a non-not-found reject failure so the send is never blocked", async () => {
    const permission = buildPermission("perm-500", "session-a")
    const store = createStore({ "session-a": [permission] }, {
      session: [{ id: "session-a", time: { created: 1 } } as Session],
    })
    const childStores = createChildStores([["/test/project", store]])
    permissionReplyError = Object.assign(new Error("permission.reply failed (500)"), { status: 500 })

    const { setActionRefs, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const errors: unknown[][] = []
    const originalError = console.error
    console.error = (...args: unknown[]) => { errors.push(args) }
    try {
      const dismissed = await dismissOpenPermissionsForSession("session-a")
      await flushBackgroundDismissals()

      expect(dismissed).toBe(true)
      const replyCallsForPermissions = replyCalls.filter((call) => call.method === "permission.reply")
      expect(replyCallsForPermissions).toHaveLength(1)
      expect(replyCallsForPermissions[0].params.requestID).toBe("perm-500")
      expect(errors).toHaveLength(1)
      expect(String(errors[0]?.[0])).toContain("[session-actions]")
    } finally {
      console.error = originalError
    }
  })

  test("puts the permissions back when the reject fails for another reason", async () => {
    const rootPermission = buildPermission("perm-root", "session-a")
    const childPermission = buildPermission("perm-child", "session-child")
    const store = createStore({ "session-a": [rootPermission] }, {
      session: [sessionFixture("session-a")],
    })
    // The subagent's session lives in its own worktree store.
    const worktreeStore = createStore({ "session-child": [childPermission] }, {
      session: [{ ...sessionFixture("session-child"), parentID: "session-a" }],
    })
    const childStores = createChildStores([["/test/project", store], ["/test/project/wt", worktreeStore]])
    permissionReplyError = Object.assign(new Error("permission.reply failed (500): unexpected status"), { status: 500 })

    const { setActionRefs, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(childStores, () => "/test/project")

    const originalError = console.error
    console.error = () => {}
    let dismissed: boolean
    try {
      dismissed = await dismissOpenPermissionsForSession("session-a")
      await flushBackgroundDismissals()
    } finally {
      console.error = originalError
    }

    expect(dismissed).toBe(true)
    // The agent is still waiting on both permissions, so each goes back to the store it came from.
    expect(store.getState().permission["session-a"]).toEqual([rootPermission])
    expect(store.getState().permission["session-child"]).toBe(undefined)
    expect(worktreeStore.getState().permission["session-child"]).toEqual([childPermission])
    expect(worktreeStore.getState().permission["session-a"]).toBe(undefined)
  })

  test("leaves ownWork worker, worker grandchild, worktree worker, and workflow-agent permissions open (#8474)", async () => {
    const workerPerm = buildPermission("perm-worker", "session-worker")
    const grandchildPerm = buildPermission("perm-grandchild", "session-worker-sub")
    const worktreeWorkerPerm = buildPermission("perm-wt-worker", "session-wt-worker")
    const workflowPerm = buildPermission("perm-workflow", "session-workflow")
    const store = createStore({
      "session-worker": [workerPerm],
      "session-worker-sub": [grandchildPerm],
      "session-workflow": [workflowPerm],
    }, {
      session: [
        sessionFixture("session-a"),
        {
          ...sessionFixture("session-worker"),
          parentID: "session-a",
          metadata: { openchamber: { kind: "operator-child", parentID: "session-a" } },
        },
        { ...sessionFixture("session-worker-sub"), parentID: "session-worker" },
        {
          ...sessionFixture("session-workflow"),
          parentID: "session-a",
          metadata: { openchamber: { kind: "workflow-agent", parentID: "session-a" } },
        },
      ],
    })
    const worktreeStore = createStore({
      "session-wt-worker": [worktreeWorkerPerm],
    }, {
      session: [
        {
          ...sessionFixture("session-wt-worker"),
          directory: "/test/project/wt",
          parentID: "session-a",
          metadata: { openchamber: { kind: "operator-child", parentID: "session-a" } },
        },
      ],
    })
    for (const session of [...store.getState().session, ...worktreeStore.getState().session]) sessionRecords.set(session.id, session)
    const { setActionRefs, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store], ["/test/project/wt", worktreeStore]]), () => "/test/project")

    const dismissed = await dismissOpenPermissionsForSession("session-a")

    expect(dismissed).toBe(false)
    expect(replyCalls.filter((call) => call.method === "permission.reply")).toHaveLength(0)
    expect(store.getState().permission["session-worker"]).toEqual([workerPerm])
    expect(store.getState().permission["session-worker-sub"]).toEqual([grandchildPerm])
    expect(store.getState().permission["session-workflow"]).toEqual([workflowPerm])
    expect(worktreeStore.getState().permission["session-wt-worker"]).toEqual([worktreeWorkerPerm])
  })

  test("rejects parent and native subagent permissions while keeping an ownWork worker permission open", async () => {
    const rootPerm = buildPermission("perm-root", "session-a")
    const subagentPerm = buildPermission("perm-subagent", "session-subagent")
    const workerPerm = buildPermission("perm-worker", "session-worker")
    const store = createStore({
      "session-a": [rootPerm],
      "session-subagent": [subagentPerm],
      "session-worker": [workerPerm],
    }, {
      session: [
        sessionFixture("session-a"),
        { ...sessionFixture("session-subagent"), parentID: "session-a" },
        {
          ...sessionFixture("session-worker"),
          parentID: "session-a",
          metadata: { openchamber: { kind: "operator-child", parentID: "session-a" } },
        },
      ],
    })
    for (const session of store.getState().session) sessionRecords.set(session.id, session)
    const { setActionRefs, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    const dismissed = await dismissOpenPermissionsForSession("session-a")
    await flushBackgroundDismissals()

    expect(dismissed).toBe(true)
    const rejectedIds = replyCalls
      .filter((call) => call.method === "permission.reply")
      .map((call) => call.params.requestID)
      .sort()
    expect(rejectedIds).toEqual(["perm-root", "perm-subagent"])
    expect(store.getState().permission["session-a"]).toBe(undefined)
    expect(store.getState().permission["session-subagent"]).toBe(undefined)
    expect(store.getState().permission["session-worker"]).toEqual([workerPerm])
  })

  test("resolves immediately while permission.reply is still pending, and restores the permission if that reject later fails with 500", async () => {
    const permission = buildPermission("perm-slow", "session-a")
    const store = createStore({ "session-a": [permission] }, {
      session: [sessionFixture("session-a")],
    })
    sessionRecords.set("session-a", sessionFixture("session-a"))
    let releaseReply!: () => void
    permissionReplyGate = new Promise<void>((resolve) => { releaseReply = resolve })
    permissionReplyError = Object.assign(new Error("permission.reply failed (500): unexpected status"), { status: 500 })

    const { setActionRefs, dismissOpenPermissionsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")

    const originalError = console.error
    console.error = () => {}
    let resolved: boolean | undefined
    const pending = dismissOpenPermissionsForSession("session-a").then((value) => { resolved = value })
    try {
      await flushBackgroundDismissals()

      expect(resolved).toBe(true)
      expect(store.getState().permission["session-a"]).toBe(undefined)
      expect(replyCalls.filter((call) => call.method === "permission.reply").map((call) => call.params.requestID)).toEqual(["perm-slow"])

      releaseReply()
      await flushBackgroundDismissals()

      expect(store.getState().permission["session-a"]).toEqual([permission])
    } finally {
      releaseReply()
      permissionReplyGate = null
      await pending
      await flushBackgroundDismissals()
      console.error = originalError
    }
  })
})

describe("setSessionWorkState", () => {
  const savedArchiveResponse = archiveBatchResponse

  beforeEach(() => {
    runtimeKey = "runtime-a"
    openchamberRouteRequests.length = 0
    globalUpsertedSessions.length = 0
    beforeSessionGetResolve = null
    beforeArchiveRouteResolve = null
    sessionRecords.set("ses-work", { ...sessionFixture("ses-work"), metadata: {} })
    archiveBatchResponse = { status: 200, body: { metadata: { openchamber: { work: { state: "open" } } } } }
  })

  afterEach(() => {
    archiveBatchResponse = savedArchiveResponse
    beforeSessionGetResolve = null
    beforeArchiveRouteResolve = null
  })

  test("tracks the session through the metadata route", async () => {
    const { setSessionWorkState } = await import("./session-actions")

    const updated = await setSessionWorkState("ses-work", "/test/project", "open")

    expect(updated?.metadata).toEqual({ openchamber: { work: { state: "open" } } })
    const request = openchamberRouteRequests.find((entry) => entry.path.endsWith("/ses-work/metadata"))
    expect(request?.body).toMatchObject({ patch: { openchamber: { work: { state: "open", openedBy: "user" } } } })
  })

  test("reports a failed write and stores nothing", async () => {
    const { setSessionWorkState } = await import("./session-actions")
    archiveBatchResponse = { status: 500, body: { error: "OpenCode is down" } }

    const failure = await setSessionWorkState("ses-work", "/test/project", "done").catch((error: Error) => error)

    expect(failure instanceof Error).toBe(true)
    expect(globalUpsertedSessions).toHaveLength(0)
  })

  test("writes nothing to the new server when the runtime switches during the read", async () => {
    const { setSessionWorkState } = await import("./session-actions")
    beforeSessionGetResolve = () => {
      runtimeKey = "runtime-b"
    }

    expect(await setSessionWorkState("ses-work", "/test/project", "done")).toBeNull()

    expect(openchamberRouteRequests).toHaveLength(0)
    expect(globalUpsertedSessions).toHaveLength(0)
  })

  test("keeps the old server's answer out of the new server's cache when the runtime switches during the write", async () => {
    const { setSessionWorkState } = await import("./session-actions")
    beforeArchiveRouteResolve = () => {
      runtimeKey = "runtime-b"
    }

    expect(await setSessionWorkState("ses-work", "/test/project", "done")).toBeNull()

    expect(globalUpsertedSessions).toHaveLength(0)
  })

  test("Done asks the server to drop the waiting sign the row shows, whatever the browser's clock says", async () => {
    const { setSessionWorkState } = await import("./session-actions")
    const turnSigns = { forMessageID: "msg_a", at: Date.now() + 60_000, waits_reader: true }
    globalActiveSessions = [{ ...sessionFixture("ses-work"), metadata: { openchamber: { work: { state: "open" }, turnSigns } } }]
    try {
      await setSessionWorkState("ses-work", "/test/project", "done")

      const request = openchamberRouteRequests.find((entry) => entry.path.endsWith("/ses-work/metadata"))
      expect(request?.body).toMatchObject({ patch: { openchamber: { work: { state: "done" }, turnSigns: null } } })
      expect(globalUpsertedSessions[0]).not.toHaveProperty("metadata.openchamber.turnSigns")
    } finally {
      globalActiveSessions = []
    }
  })

  test("a session the sidebar shows is tracked with one request and shown as tracked before it answers", async () => {
    const { setSessionWorkState } = await import("./session-actions")
    globalActiveSessions = [{ ...sessionFixture("ses-work"), metadata: {} }]
    replyCalls.length = 0
    let shownBeforeAnswer = 0
    beforeArchiveRouteResolve = () => {
      shownBeforeAnswer = globalUpsertedSessions.length
    }
    try {
      const updated = await setSessionWorkState("ses-work", "/test/project", "open")

      expect(replyCalls.filter((call) => call.method === "session.get")).toHaveLength(0)
      expect(openchamberRouteRequests.filter((entry) => entry.path.endsWith("/ses-work/metadata"))).toHaveLength(1)
      expect(shownBeforeAnswer).toBe(1)
      expect(globalUpsertedSessions[0]).toMatchObject({ metadata: { openchamber: { work: { state: "open" } } } })
      expect(updated?.metadata).toEqual({ openchamber: { work: { state: "open" } } })
    } finally {
      globalActiveSessions = []
    }
  })
});

describe("sendRecoveredFormAnswer", () => {
  const recoveredForm: FormRequest = {
    id: "frm_recovered",
    sessionID: "session-a",
    title: "Questions",
    metadata: { kind: "question", tool: { messageID: "message-ask", id: "tool_ask" } },
    fields: [{ key: "q0", title: "Color", type: "string", options: [{ value: "Red", label: "Red" }] }],
  }

  const askMessage: Message = {
    id: "message-ask",
    sessionID: "session-a",
    role: "assistant",
    time: { created: 1 },
    agent: "build",
    providerID: "prov",
    modelID: "mod",
    variant: "think",
  }

  const askSession: Session = {
    id: "session-a",
    projectID: "proj",
    directory: "/test/project",
    title: "Ask",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  }

  const question: RecoveredQuestion = {
    form: recoveredForm,
    directory: "/test/project",
    sessionID: "session-a",
    toolMessageID: "message-ask",
    evidence: "tool-interrupted",
  }

  const questionStore = () => createStore({}, {
    session: [askSession],
    message: { "session-a": [askMessage] },
  })

  beforeEach(() => {
    resetRecoverableQuestions()
    noteQuestionFormSnapshot("/test/project", [recoveredForm])
    sendMessageCalls.length = 0
    sendMessageBehavior = async () => {}
    runtimeKey = "default-runtime"
  })

  test("starts a new turn on the session that asked, with its own configuration", async () => {
    const { sendRecoveredFormAnswer, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", questionStore()]]), () => "/test/project")

    await sendRecoveredFormAnswer(question, "the answer")

    expect(sendMessageCalls).toEqual([{
      content: "the answer",
      providerID: "prov",
      modelID: "mod",
      agent: "build",
      variant: "think",
      queuedGoal: null,
      target: { runtimeKey: "default-runtime", sessionId: "session-a", directory: "/test/project" },
    }])
    // The card is done only after the send was accepted.
    expect(useRecoverableQuestionsStore.getState().outcomes.get("session-a\u0000frm_recovered")).toBe("answered")
  })

  test("the new turn carries the serialized answer payload", async () => {
    const { sendRecoveredFormAnswer, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", questionStore()]]), () => "/test/project")
    const values: FormValues = {
      q0: { text: '', number: null, boolean: false, selected: ['Red'], custom: false, acknowledged: false },
    }

    await sendRecoveredFormAnswer(question, serializeFormAnswerAsMarkdown(recoveredForm, buildFormAnswer(recoveredForm.fields, values)))

    expect(sendMessageCalls).toHaveLength(1)
    expect(sendMessageCalls[0]?.content).toContain('# Questions')
    expect(sendMessageCalls[0]?.content).toContain('**Answer:** Red')
    expect(sendMessageCalls[0]?.content).toContain('{"q0":"Red"}')
  })

  test("a deferred question's answer opens with the lead-in and carries the marker", async () => {
    const { sendRecoveredFormAnswer, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", questionStore()]]), () => "/test/project")

    await sendRecoveredFormAnswer({ ...question, evidence: "deferred-on-send" }, "the answer")

    expect(sendMessageCalls.map((call) => [call.content, call.metadata])).toEqual([
      [`${DEFERRED_ANSWER_LEAD_IN}\n\nthe answer`, { openchamber: { deferredAnswer: { formID: "frm_recovered" } } }],
    ])
    expect(useRecoverableQuestionsStore.getState().outcomes.get("session-a\u0000frm_recovered")).toBe("answered")
  })

  test("a rejected send keeps the question recoverable", async () => {
    const { sendRecoveredFormAnswer, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", questionStore()]]), () => "/test/project")
    sendMessageBehavior = async () => {
      throw new Error("send failed")
    }

    await expect(sendRecoveredFormAnswer(question, "the answer")).rejects.toThrow("send failed")

    // No tombstone: the card and the draft the surface keeps stay for a retry.
    expect(useRecoverableQuestionsStore.getState().outcomes.has("session-a\u0000frm_recovered")).toBe(false)
  })

  test("a duplicate submission reuses the first send", async () => {
    const { sendRecoveredFormAnswer, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", questionStore()]]), () => "/test/project")
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    sendMessageBehavior = async () => {
      await gate
    }

    const first = sendRecoveredFormAnswer(question, "the answer")
    const second = sendRecoveredFormAnswer(question, "the answer")
    await Promise.resolve()
    expect(sendMessageCalls).toHaveLength(1)
    release()
    await Promise.all([first, second])
    expect(sendMessageCalls).toHaveLength(1)
  })

  test("a completion after a runtime switch leaves the next runtime alone", async () => {
    const { sendRecoveredFormAnswer, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", questionStore()]]), () => "/test/project")
    sendMessageBehavior = async () => {
      runtimeKey = "runtime-b"
    }

    await sendRecoveredFormAnswer(question, "the answer")

    expect(sendMessageCalls).toHaveLength(1)
    expect(useRecoverableQuestionsStore.getState().outcomes.has("session-a\u0000frm_recovered")).toBe(false)
  })
})

describe("a session created with a title", () => {
  beforeEach(() => {
    replyCalls.length = 0
    globalUpsertedSessions.length = 0
    registeredSessionDirectories.length = 0
  })

  test("records the user's title and preserves existing metadata", async () => {
    const source = createStore({}, { session: [] })
    const { createSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const session = await createSession("My task", "/test/project", { custom: "kept", openchamber: { kind: "review" } })

    expect(session?.id).toBe("created")
    const created = replyCalls.find((call) => call.method === "session.create")
    expect(created?.params.metadata).toEqual({
      custom: "kept",
      openchamber: { kind: "review", workTitle: { title: "My task", by: "user" } },
    })
  })

  test("leaves the metadata alone when no title is given", async () => {
    const source = createStore({}, { session: [] })
    const { createSession, setActionRefs } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", source]]), () => "/test/project")

    const session = await createSession(undefined, "/test/project")

    expect(session?.id).toBe("created")
    const created = replyCalls.find((call) => call.method === "session.create")
    expect(created?.params.metadata).toBeUndefined()
  })
})

describe("replies and the cross-directory request index", () => {
  const taggedError = (tag: string, status?: number) => Object.assign(new Error(tag), { tag, status })
  const waiting = (id: string) => ({ id, sessionID: "session-a", title: "Questions" })
  const asking = (id: string) => ({ id, sessionID: "session-a", action: "bash", resources: ["ls"] })
  const hostRead = (sessionID: string, pending: { forms?: ReturnType<typeof waiting>[]; permissions?: ReturnType<typeof asking>[] }) =>
    async () => ({ sessions: {}, pending: { [sessionID]: { forms: [], permissions: [], pages: [], ...pending } }, serverTime: 0 })
  const seed = async (sessionID: string, pending: Parameters<typeof hostRead>[1], directory = "/test/project") => {
    const { readHostBlockingRequestsSnapshot } = await import("./global-blocking-requests")
    await readHostBlockingRequestsSnapshot(hostRead(sessionID, pending), () => directory)
  }
  const indexed = async (kind: "forms" | "permissions") => {
    const { useGlobalBlockingRequestsStore } = await import("./global-blocking-requests")
    return (useGlobalBlockingRequestsStore.getState().bySession.get("session-a")?.[kind] ?? []).map((request) => request.id)
  }
  const rejectionOf = (sent: Promise<void>) => sent.then(() => null, (caught: Error) => caught)
  const actions = async () => {
    const module = await import("./session-actions")
    module.setActionRefs(createChildStores([]), () => "/test/project")
    return module
  }

  beforeEach(async () => {
    const { resetGlobalBlockingRequests } = await import("./global-blocking-requests")
    resetGlobalBlockingRequests()
    replyCalls.length = 0
    formReplyError = null
    formCancelError = null
    permissionReplyError = null
    sessionRecords.clear()
    fetchedSessionRecords.clear()
    sessionRecords.set("session-a", sessionFixture("session-a"))
  })
  afterEach(async () => {
    const { resetGlobalBlockingRequests } = await import("./global-blocking-requests")
    resetGlobalBlockingRequests()
    formReplyError = null
    formCancelError = null
    permissionReplyError = null
    sessionRecords.clear()
    fetchedSessionRecords.clear()
  })

  for (const [outcome, error] of [
    ["succeeded", null],
    ["found the form already settled", taggedError("FormAlreadySettledError", 409)],
    ["found the form gone", taggedError("FormNotFoundError", 404)],
  ] as const) {
    for (const action of ["replyToForm", "cancelForm"] as const) {
      test(`${action} that ${outcome} settles the form for good`, async () => {
        const module = await actions()
        const { readHostBlockingRequestsSnapshot } = await import("./global-blocking-requests")
        await seed("session-a", { forms: [waiting("q-1")] })
        formReplyError = error
        formCancelError = error

        // The host read starts before the reply and answers after it.
        await readHostBlockingRequestsSnapshot(async () => {
          const sent = action === "replyToForm" ? module.replyToForm("session-a", "q-1", { choice: true }) : module.cancelForm("session-a", "q-1")
          expect(await rejectionOf(sent)).toBe(error)
          expect(await indexed("forms")).toEqual([])
          return hostRead("session-a", { forms: [waiting("q-1")] })()
        }, () => "/test/project")
        expect(await indexed("forms")).toEqual([])

        await seed("session-a", { forms: [waiting("q-1"), waiting("q-2")] })
        expect(await indexed("forms")).toEqual(["q-2"])
      })
    }
  }

  for (const [failure, error] of [
    ["a missing location", taggedError("LocationNotFoundError")],
    ["a lost connection", new Error("transport failure")],
    ["a 404 that names no request", Object.assign(new Error("unexpected status"), { status: 404 })],
  ] as const) {
    test(`${failure} settles nothing`, async () => {
      const module = await actions()
      await seed("session-a", { forms: [waiting("q-1")], permissions: [asking("p-1")] })
      formReplyError = error
      formCancelError = error
      permissionReplyError = error

      expect(await rejectionOf(module.replyToForm("session-a", "q-1", { choice: true }))).toBe(error)
      expect(await rejectionOf(module.cancelForm("session-a", "q-1"))).toBe(error)
      expect(await rejectionOf(module.respondToPermission("session-a", "p-1", "once"))).toBe(error)
      expect(await rejectionOf(module.dismissPermission("session-a", "p-1"))).toBe(error)

      expect(await indexed("forms")).toEqual(["q-1"])
      expect(await indexed("permissions")).toEqual(["p-1"])
    })
  }

  for (const action of ["respondToPermission", "dismissPermission"] as const) {
    test(`${action} on a permission that is gone settles it for good`, async () => {
      const module = await actions()
      await seed("session-a", { permissions: [asking("p-1")] })
      permissionReplyError = taggedError("PermissionNotFoundError", 404)

      const sent = action === "respondToPermission" ? module.respondToPermission("session-a", "p-1", "once") : module.dismissPermission("session-a", "p-1")
      expect(await rejectionOf(sent)).toBe(permissionReplyError)
      await seed("session-a", { permissions: [asking("p-1"), asking("p-2")] })

      expect(await indexed("permissions")).toEqual(["p-2"])
    })
  }

  test("a send leaves an already settled form removed", async () => {
    const store = createStore({}, { session: [sessionFixture("session-a")], form: { "session-a": [buildForm("q-1", "session-a")] } })
    const { setActionRefs, dismissOpenFormsForSession } = await import("./session-actions")
    setActionRefs(createChildStores([["/test/project", store]]), () => "/test/project")
    formCancelError = taggedError("FormAlreadySettledError", 409)

    await dismissOpenFormsForSession("session-a")
    await flushBackgroundDismissals()

    expect(replyCalls.filter((call) => call.method === "form.cancel")).toHaveLength(1)
    expect(store.getState().form["session-a"]).toBe(undefined)
  })

  // SAFETY: the reply reads only the record's id and directory fields.
  for (const [where, record, expected] of [
    ["the folder the index names", { id: "session-far" } as Session, "/other/project"],
    ["its record's own folder", { id: "session-far", directory: "/other/project/wt" } as Session, "/other/project/wt"],
  ] as const) {
    test(`a reply to a session the client does not know goes to ${where}`, async () => {
      const module = await actions()
      await seed("session-far", {
        forms: [{ id: "q-far", sessionID: "session-far", title: "Questions" }],
        permissions: [{ id: "p-far", sessionID: "session-far", action: "bash", resources: ["ls"] }],
      }, "/other/project")
      fetchedSessionRecords.set("session-far", record)

      await module.replyToForm("session-far", "q-far", { choice: true })
      await module.respondToPermission("session-far", "p-far", "once")

      const directoriesOf = (method: string) => replyCalls.filter((call) => call.method === method).map((call) => call.params.directory)
      expect(directoriesOf("session.get")).toEqual(["/other/project", "/other/project"])
      expect(directoriesOf("form.reply")).toEqual([expected])
      expect(directoriesOf("permission.reply")).toEqual([expected])
    })
  }
})
