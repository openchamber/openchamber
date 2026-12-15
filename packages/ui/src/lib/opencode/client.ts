import { directoryHeaders, toOpenCodeDirectory } from "./directory-headers"

import { AgentUnavailableError } from "./agent-unavailable-error"
import { isWindowedChildSession } from "@/lib/windowedChildSession"
import { ROOTS_ONLY_CAPABILITY, ROOTS_ONLY_HEADER, ServerCapabilities } from "./server-capabilities"
import { readFolderAgents } from "./folder-agents"
import { requireModelCatalogLocations, waitForLocationPlugins } from "./location-plugins"
import { isLocationNotFoundError } from "./location-errors"
import { ClientError, OpenCode, type OpenCodeClient } from "@opencode/client"
import type {
  FileDiffInfo,
  SessionDiffInput,
  FormAnswer,
  FormInfo,
  LocationGetOutput,
  SessionInboxDelivery,
  SessionRevert,
} from "@opencode/client"
import { z } from "zod"
import type { FilesAPI } from "../api/types"
import { getDesktopHomeDirectory } from "../desktop"
import { isAmbiguousTransportFailure, isDefiniteTransportFailure, markAmbiguousTransportFailure, markDefiniteTransportFailure, markUndeliveredTransportFailure } from "@/lib/relay/transport-error"
import { FilesystemError, parseFilesystemErrorReason } from "@/lib/api/files-errors"
import type { ContextPartMetadata } from "@/lib/messages/contextParts"
import { getRuntimeUrlResolver } from "@/lib/runtime-url"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { captureRuntimeCleanup } from "@/lib/runtime-cleanup"
import { clearOpenCodeTrustPause, forgetOpenCodeTrustDeclines, isDeliberateOpenCodeRequest, openCodeTrustRefusalDirectory, requestOpenCodeTrust } from "@/lib/opencodeTrust"
import { isRelayModeActive } from "@/lib/relay/runtime-tunnel"
import { traitsOf } from "@/lib/locations/traits"
import { isSpaceDirectoryStopped, spaceProjectDirectoryOf } from "@/lib/spaces/spaces-store"
import { sessionPageMarksSchema, type SessionListOptions, type SessionPage } from "./session-page"
export type { SessionListOptions, SessionPage } from "./session-page"
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch"
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry"
import { markStartupTrace } from "@/lib/startupTrace"
import { assertProviderCircuitClosed, recordProviderError, recordProviderSuccess } from "./provider-tracker"
import { captureSendRuntime, inSessionSendOrder, noteSentMessage, resendWhileUndelivered, stopPendingResends } from "./prompt-resend"
import { runtimeRoutingFailureOf, validateRuntimeResponse } from "./runtime-routing"
import { normalizePath } from "@/lib/pathNormalization"
import { PART_SHELLS_HEADER, PART_SHELLS_VERSION } from "./toolContentShells"
import { isAutoModel } from "@/lib/routing/autoModel"
import { activeSessionSnapshotSchema, hostSessionStatusSnapshotSchema, type HostSessionStatusSnapshot } from "./session-status"
import {
  compact,
  type Agent,
  type Command,
  type Config,
  type McpServerStatus,
  type Message,
  type Metadata,
  type ModelSelection,
  type Part,
  type PermissionReply,
  type PermissionRequest,
  type Project,
  type Session,
  type SessionStatus,
  type Skill,
  type SyntheticMessage,
  type UserMessage,
  type Vcs,
  toModelRef,
} from "./model"
import { ascendingId } from "./ids"
import { matchSkillMentions, type SkillAttachmentRef, type SkillMentions } from "./skill-mentions"
import { runningShellFromWire, shellCancellationNote, type RunningShell, type ShellToStop } from "./background-shell"
import { runningImageJobFromWire, type RunningImageJob } from "./background-image"
import { writeTempFiles, type TempFileResult, type TempFileSource } from "./temp-files"
import { subagentCancellationNote } from "./subagent-run"
import { toJsonRecord } from "./json"
import { projectProviderCatalog, type ProviderCatalog } from "./provider-catalog"
import { readMessageThroughAncestors } from "./message-ownership"
import { findMessagePageItem } from "./messagePaging"
import {
  mergeConfigDocuments,
  projectAgent,
  projectInboxMessage,
  projectMessages,
  projectProject,
  projectSession,
  projectVcs,
  readIntegrationPolicies,
  readProviderPolicyConfig,
  type IntegrationPolicy,
} from "./projection"

export type { OpenCodeClient }

const DEFAULT_BASE_URL = import.meta.env.VITE_OPENCODE_URL || "/api"
const CONFIG_CACHE_TTL_MS = 10_000
const OPENCODE_HEALTH_TIMEOUT_MS = 4_000
const DEFAULT_SESSION_PAGE_LIMIT = 100
const SHELL_OUTPUT_TAIL_BYTES = 64 * 1024
const OPENS_LOCATION = /\/api\/(?:agent|provider|config)$/


// external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/client The generated client throws declared tagged error bodies without their HTTP status.
const STATUS_BY_TAG = new Map<string, number>([
  ["InvalidRequestError", 400],
  ["InvalidCursorError", 400],
  ["FormInvalidAnswerError", 400],
  ["UnauthorizedError", 401],
  ["ForbiddenError", 403],
  ["SessionNotFoundError", 404],
  ["MessageNotFoundError", 404],
  ["PermissionNotFoundError", 404],
  ["FormNotFoundError", 404],
  ["AgentNotFoundError", 404],
  ["CommandNotFoundError", 404],
  ["SkillNotFoundError", 404],
  ["ProviderNotFoundError", 404],
  ["McpServerNotFoundError", 404],
  ["ProjectNotFoundError", 404],
  ["FileNotFoundError", 404],
  ["PtyNotFoundError", 404],
  ["ShellNotFoundError", 404],
  ["ConflictError", 409],
  ["SessionBusyError", 409],
  ["FormAlreadySettledError", 409],
  ["ServiceUnavailableError", 503],
  ["UnknownError", 500],
])

export type OpencodeHealthProbe = "healthy" | "unhealthy" | "unreachable"

export class OpencodeApiError extends Error {
  readonly operation: string
  readonly status: number | undefined
  readonly tag: string | undefined
  readonly detail: string
  readonly ref: string | undefined

  constructor(operation: string, message: string, options: { status?: number; tag?: string; ref?: string; cause?: unknown }) {
    super(`${operation} failed${options.status ? ` (${options.status})` : ""}: ${message}`, { cause: options.cause })
    this.name = "OpencodeApiError"
    this.operation = operation
    this.status = options.status
    this.tag = options.tag
    this.detail = message
    this.ref = options.ref
  }
}

export { AgentUnavailableError }

const taggedErrorSchema = z.object({ _tag: z.string(), message: z.string().optional(), ref: z.string().optional() })

export function normalizeOpencodeError(operation: string, error: unknown): OpencodeApiError {
  if (error instanceof OpencodeApiError) return error
  const routingError = runtimeRoutingFailureOf(error)
  if (routingError) {
    const wrapped = new OpencodeApiError(operation, routingError.message, { status: routingError.status, cause: error })
    return routingError.undelivered ? markUndeliveredTransportFailure(wrapped) : markDefiniteTransportFailure(wrapped)
  }
  if (error instanceof ClientError) {
    if (error.reason === "UnexpectedStatus") {
      const status = (error.cause as { status?: unknown } | undefined)?.status
      return new OpencodeApiError(operation, `unexpected status`, {
        status: typeof status === "number" ? status : undefined,
        cause: error,
      })
    }
    const wrapped = new OpencodeApiError(operation, error.reason === "Transport" ? "transport failure" : error.reason, {
      cause: error.cause ?? error,
    })
    if (error.reason === "Transport") markAmbiguousTransportFailure(wrapped)
    return wrapped
  }
  const tagged = taggedErrorSchema.safeParse(error)
  if (tagged.success) {
    return new OpencodeApiError(operation, tagged.data.message ?? tagged.data._tag, {
      status: STATUS_BY_TAG.get(tagged.data._tag),
      tag: tagged.data._tag,
      ref: tagged.data.ref,
      cause: error,
    })
  }
  if (error instanceof Error) {
    const wrapped = new OpencodeApiError(operation, error.message, { cause: error })
    if (isAmbiguousTransportFailure(error)) markAmbiguousTransportFailure(wrapped)
    return wrapped
  }
  return new OpencodeApiError(operation, String(error), { cause: error })
}

export type { SkillMentions } from "./skill-mentions"

const isSkillNotFound = (error: OpencodeApiError): boolean =>
  error.tag === "InvalidRequestError" && error.detail.startsWith("Skill not found")

export const isOpencodeNotFound = (error: unknown): boolean =>
  error instanceof OpencodeApiError && error.status === 404

async function call<T>(operation: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run()
  } catch (error) {
    throw normalizeOpencodeError(operation, error)
  }
}


const ABSOLUTE_URL_PATTERN = /^[a-zA-Z][a-zA-Z\d+\-.]*:\/\//
const ensureAbsoluteBaseUrl = (candidate: string): string => {
  const normalized = typeof candidate === "string" && candidate.trim().length > 0 ? candidate.trim() : "/api"

  if (ABSOLUTE_URL_PATTERN.test(normalized)) {
    return normalized
  }

  if (typeof window === "undefined") {
    return normalized
  }

  const baseReference = window.location?.href || window.location?.origin
  if (!baseReference) {
    return normalized
  }

  try {
    return new URL(normalized, baseReference).toString()
  } catch (error) {
    console.warn("Failed to normalize OpenCode base URL:", error)
    return normalized
  }
}

const resolveRuntimeBaseUrl = (): string | null => {
  try {
    return getRuntimeUrlResolver().api("/api")
  } catch {
    return null
  }
}

type AbortSignalConstructorWithTimeout = typeof AbortSignal & {
  timeout?: (milliseconds: number) => AbortSignal
}

const createTimeoutSignal = (timeoutMs: number): { signal: AbortSignal; cleanup: () => void } => {
  const abortSignal = typeof AbortSignal !== "undefined" ? (AbortSignal as AbortSignalConstructorWithTimeout) : undefined
  if (typeof abortSignal?.timeout === "function") {
    return { signal: abortSignal.timeout(timeoutMs), cleanup: () => undefined }
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)
  return {
    signal: controller.signal,
    cleanup: () => clearTimeout(timeoutId),
  }
}

// external: #2470 Half-open reads can hold bootstrap slots indefinitely; non-streaming reads have a deadline.
const OPENCODE_REQUEST_TIMEOUT_MS = 30_000

// external: #6366 Usage aggregation can take minutes on large histories and uses the proxy deadline.
const OPENCODE_STATS_REQUEST_TIMEOUT_MS = 4 * 60_000

const isEventStreamUrl = (url: URL): boolean => url.pathname.endsWith("/event") || url.pathname.endsWith("/log")
const isUsageStatsUrl = (url: URL): boolean => url.pathname.endsWith("/experimental/session/stats")

type RuntimeOpencodeClientConfig = {
  baseUrl: string
  directory?: string | null
  requestTimeoutMs?: number
}

// external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/client The generated client appends /api routes to the base path, so it receives the mount parent.

const toOpencodeClientRoot = (baseUrl: string): string => baseUrl.replace(/\/api\/*$/, "") || "/"

const requestUrlOf = (input: string | URL | Request): URL => (
  input instanceof URL ? input : new URL(input instanceof Request ? input.url : input)
)

const requestMethodOf = (input: string | URL | Request, init?: RequestInit): string => (
  String(init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase()
)

export const createRuntimeOpencodeClient = (config: RuntimeOpencodeClientConfig): OpenCodeClient => {
  const requestTimeoutMs = config.requestTimeoutMs ?? OPENCODE_REQUEST_TIMEOUT_MS
  const send = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = requestUrlOf(input)
    if (isEventStreamUrl(url) || requestMethodOf(input, init) === "POST") {
      return validateRuntimeResponse(await runtimeFetch(input, init))
    }
    const timeoutMs = isUsageStatsUrl(url) ? OPENCODE_STATS_REQUEST_TIMEOUT_MS : requestTimeoutMs
    const timeout = createTimeoutSignal(timeoutMs)
    const callerSignal = init?.signal !== undefined
      ? init.signal
      : input instanceof Request ? input.signal : undefined
    const supportsAny = typeof AbortSignal !== "undefined" && typeof (AbortSignal as { any?: unknown }).any === "function"
    let signal: AbortSignal
    let detachFallback: (() => void) | null = null
    if (callerSignal && supportsAny) {
      signal = (AbortSignal as typeof AbortSignal & { any: (signals: AbortSignal[]) => AbortSignal }).any([
        callerSignal,
        timeout.signal,
      ])
    } else if (callerSignal) {
      const controller = new AbortController()
      const abortFromCaller = () => controller.abort(callerSignal.reason)
      const abortFromTimeout = () => controller.abort(timeout.signal.reason)
      if (callerSignal.aborted) {
        abortFromCaller()
      } else if (timeout.signal.aborted) {
        abortFromTimeout()
      } else {
        callerSignal.addEventListener("abort", abortFromCaller, { once: true })
        timeout.signal.addEventListener("abort", abortFromTimeout, { once: true })
        detachFallback = () => {
          callerSignal.removeEventListener("abort", abortFromCaller)
          timeout.signal.removeEventListener("abort", abortFromTimeout)
        }
      }
      signal = controller.signal
    } else {
      signal = timeout.signal
    }
    const cleanup = () => {
      detachFallback?.()
      timeout.cleanup()
    }
    let responseHasBody = false
    try {
      const response = await runtimeFetch(input, { ...init, signal })
      validateRuntimeResponse(response)
      responseHasBody = response.body !== null
      return response
    } catch (error) {
      if (timeout.signal.aborted && !callerSignal?.aborted) {
        throw new Error(`OpenCode request timed out after ${timeoutMs}ms`)
      }
      throw error
    } finally {
      if (!responseHasBody || signal.aborted) cleanup()
      else signal.addEventListener("abort", cleanup, { once: true })
    }
  }
  return OpenCode.make({
    baseUrl: toOpencodeClientRoot(config.baseUrl),
    headers: directoryHeaders(config.directory),
    fetch: async (input: string | URL | Request, init?: RequestInit) => {
      const retryInput = input instanceof Request ? input.clone() : input
      const response = await send(input, init)
      if (response.ok && config.directory && OPENS_LOCATION.test(requestUrlOf(input).pathname)) {
        clearOpenCodeTrustPause(config.directory)
      }
      const directory = await openCodeTrustRefusalDirectory(response)
      if (!directory) return response
      const deliberate = isDeliberateOpenCodeRequest(requestMethodOf(input, init), requestUrlOf(input).pathname)
      const trusted = await requestOpenCodeTrust(directory, { deliberate, alias: config.directory ?? undefined })
      if (!trusted) return response
      void response.body?.cancel().catch(() => undefined)
      return send(retryInput, init)
    },
  })
}


type FilesystemEntry = {
  name: string
  path: string
  isDirectory: boolean
  isFile: boolean
  isSymbolicLink?: boolean
}

export type ProjectFileSearchHit = {
  name: string
  path: string
  relativePath: string
  extension?: string
}

type FileInputLite = {
  id?: string
  type: "file"
  mime: string
  filename?: string
  url: string
}

type DirectorySwitchResult = {
  success: boolean
  restarted: boolean
  path: string
}

export type MessagePage = {
  items: Array<{ info: Message; parts: Part[] }>
  cursor: { previous?: string; next?: string }
}

export type PendingInboxMessage = {
  info: UserMessage | SyntheticMessage
  parts: Part[] | null
}

export type { ProviderCatalog }

type FetchPermissionResult =
  | { state: "ok"; permission: PermissionRequest }
  | { state: "resolved" }
  | { state: "unknown" }

type DirectoryAvailability = "available" | "missing" | "unknown"
type PendingRequestListOptions = {
  directories?: Array<string | null | undefined>
}
const directoryStatsSchema = z.object({
  results: z.array(z.object({
    path: z.string(),
    isDirectory: z.boolean().optional(),
    reason: z.string().optional(),
    realPath: z.string().optional(),
  })).optional(),
})

const DIRECTORY_AVAILABILITY_BATCH_WINDOW_MS = 15
const DIRECTORY_AVAILABILITY_BATCH_MAX_PATHS = 200

let pendingDirectoryAvailability: {
  runtimeKey: string
  waiters: Map<string, Array<(value: DirectoryAvailability) => void>>
  timer: ReturnType<typeof setTimeout> | null
} | null = null

const flushDirectoryAvailability = async (): Promise<void> => {
  const batch = pendingDirectoryAvailability
  pendingDirectoryAvailability = null
  if (!batch) return

  if (batch.runtimeKey !== getRuntimeKey()) {
    for (const waiters of batch.waiters.values()) {
      for (const resolve of waiters) resolve("unknown")
    }
    return
  }

  const paths = [...batch.waiters.keys()]
  const chunks: string[][] = []
  for (let index = 0; index < paths.length; index += DIRECTORY_AVAILABILITY_BATCH_MAX_PATHS) {
    chunks.push(paths.slice(index, index + DIRECTORY_AVAILABILITY_BATCH_MAX_PATHS))
  }

  const results = new Map<string, DirectoryAvailability>()
  await Promise.all(chunks.map(async (chunk) => {
    try {
      const response = await runtimeFetch("/api/fs/directory-stats", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paths: chunk }),
      })
      const body = directoryStatsSchema.safeParse(await response.json().catch(() => null)).data
      for (const entry of body?.results ?? []) {
        if (entry.isDirectory === true) {
          results.set(entry.path, "available")
          continue
        }
        const reason = parseFilesystemErrorReason(entry.reason)
        results.set(entry.path, reason === "not-found" || reason === "not-directory" ? "missing" : "unknown")
      }
    } catch {
      // Transport failure: this chunk's waiters stay `unknown`, matching the single probe.
    }
  }))

  for (const [directory, waiters] of batch.waiters) {
    const value = results.get(directory) ?? "unknown"
    for (const resolve of waiters) resolve(value)
  }
}

const readDirectoryAvailability = (normalized: string): Promise<DirectoryAvailability> => {
  if (!pendingDirectoryAvailability) {
    pendingDirectoryAvailability = { runtimeKey: getRuntimeKey(), waiters: new Map(), timer: null }
  }
  const batch = pendingDirectoryAvailability
  return new Promise<DirectoryAvailability>((resolve) => {
    const waiters = batch.waiters.get(normalized) ?? []
    waiters.push(resolve)
    batch.waiters.set(normalized, waiters)
    if (batch.timer === null) {
      batch.timer = setTimeout(() => {
        void flushDirectoryAvailability()
      }, DIRECTORY_AVAILABILITY_BATCH_WINDOW_MS)
    }
  })
}

const normalizeFsPath = (path: string): string => path.replace(/\\/g, "/")
const FS_LIST_CACHE_TTL_MS = 400

const getDesktopFilesApi = (): FilesAPI | null => {
  const apis = getRegisteredRuntimeAPIs()
  if (apis && apis.runtime?.isDesktop && apis.files) {
    return apis.files
  }
  return null
}

const FS_HOME_ROUTE = "/api/fs/home"

const fsAbsolutePathSchema = z.string().trim().regex(/^(?:\/|[A-Za-z]:[\\/]|\\\\)/)
const fsHomeResponseSchema = z.object({
  home: fsAbsolutePathSchema,
  chatsRoot: fsAbsolutePathSchema.optional(),
  canonicalChatsRoot: fsAbsolutePathSchema.optional(),
  canonicalLegacyChatsRoot: fsAbsolutePathSchema.optional(),
})

export type SyntheticContextInput = {
  id?: string
  text: string
  metadata?: ContextPartMetadata
  description?: string
}

const pageCursor = (cursor: { previous?: string | null; next?: string | null }) =>
  compact({ previous: cursor.previous ?? undefined, next: cursor.next ?? undefined })

const dedupeById = <T extends { id: string }>(lists: T[][]): T[] => {
  const merged: T[] = []
  const seen = new Set<string>()
  for (const list of lists) {
    for (const item of list) {
      if (!item?.id || seen.has(item.id)) continue
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
}


class OpencodeService {
  private client: OpenCodeClient
  private baseUrl: string
  private scopedClients: Map<string, OpenCodeClient> = new Map()
  private capabilities = new ServerCapabilities()
  private currentDirectory: string | undefined = undefined
  private directoryContextQueue: Promise<void> = Promise.resolve()
  private listDirectoryInFlight: Map<string, Promise<FilesystemEntry[]>> = new Map()
  private providerCatalogInFlight: Map<string, Promise<ProviderCatalog>> = new Map()
  private listAgentsInFlight: Map<string, Promise<Agent[]>> = new Map()
  private configInFlight: Map<string, Promise<Config>> = new Map()
  private configCache: Map<string, { config: Config; expiresAt: number }> = new Map()
  private configCacheGeneration = 0
  private listDirectoryCache: Map<string, { entries: FilesystemEntry[]; expiresAt: number }> = new Map()

  constructor(baseUrl: string = DEFAULT_BASE_URL) {
    const runtimeBase = resolveRuntimeBaseUrl()
    const requestedBaseUrl = runtimeBase || baseUrl
    this.baseUrl = ensureAbsoluteBaseUrl(requestedBaseUrl)
    this.client = createRuntimeOpencodeClient({ baseUrl: this.baseUrl })
  }

  private assertRuntimeUnchanged(runtimeKey?: string): void {
    if (runtimeKey && runtimeKey !== getRuntimeKey()) {
      throw new Error("Message was not sent because the runtime changed.")
    }
  }

  getBaseUrl(): string {
    return this.baseUrl
  }

  reconnectToRuntimeBaseUrl(): void {
    const runtimeBase = resolveRuntimeBaseUrl()
    const nextBaseUrl = ensureAbsoluteBaseUrl(runtimeBase || DEFAULT_BASE_URL)
    this.baseUrl = nextBaseUrl
    this.client = createRuntimeOpencodeClient({ baseUrl: this.baseUrl })
    this.scopedClients.clear()
    this.listDirectoryInFlight.clear()
    this.providerCatalogInFlight.clear()
    this.clearAgentListRequests()
    this.clearConfigCache()
    this.listDirectoryCache.clear()
  }

  getSdkClient(): OpenCodeClient {
    return this.client
  }

  async setResponseStyleInstruction(directory: string, sessionID: string, instruction: string | null): Promise<void> {
    const entry = this.getScopedSdkClient(directory).experimental.session.instructions.entry
    const key = "openchamber.response-style"
    const value = instruction?.trim()
    if (value) await entry.put({ sessionID, key, value })
    else await entry.remove({ sessionID, key })
  }

  async captureSessionCleanup(directory: string | null | undefined, runtimeKey: string): Promise<(sessionID: string) => Promise<void>> {
    const cleanup = await captureRuntimeCleanup(runtimeKey)
    return (sessionID) => cleanup(async ({ fetch, baseUrl }) => {
      const client = OpenCode.make({
        baseUrl: ensureAbsoluteBaseUrl(baseUrl || "/"),
        headers: directoryHeaders(directory || undefined),
        fetch,
      })
      try {
        await client.session.remove({ sessionID })
      } catch (error) {
        if (!isOpencodeNotFound(normalizeOpencodeError("session.remove", error))) throw error
      }
    })
  }

  getScopedSdkClient(directory: string | null): OpenCodeClient {
    const normalized = this.normalizeCandidatePath(directory) ?? directory
    const key = normalized || ""
    const existing = this.scopedClients.get(key)
    if (existing) {
      return existing
    }
    const scoped = createRuntimeOpencodeClient({ baseUrl: this.baseUrl, directory: normalized })
    this.scopedClients.set(key, scoped)
    return scoped
  }

  private hostClientOfSpace(directory: string | undefined): OpenCodeClient {
    const projectDirectory = spaceProjectDirectoryOf(directory)
    return projectDirectory ? this.getScopedSdkClient(projectDirectory) : this.client
  }

  private clientFor(directory?: string | null): OpenCodeClient {
    if (directory === null) return this.getScopedSdkClient(null)
    const resolved = this.resolveDirectory(directory)
    return resolved ? this.getScopedSdkClient(resolved) : this.client
  }

  private resolveDirectory(directory?: string | null): string | undefined {
    return this.normalizeCandidatePath(directory) ?? this.currentDirectory
  }

  private normalizeCandidatePath(path?: string | null): string | null {
    return normalizePath(path)
  }

  private deriveHomeDirectory(path: string): { homeDirectory: string; username?: string } {
    const windowsMatch = path.match(/^([A-Za-z]:)(?:\/|$)/)
    if (windowsMatch) {
      const drive = windowsMatch[1]
      const remainder = path.slice(drive.length + (path.charAt(drive.length) === "/" ? 1 : 0))
      const segments = remainder.split("/").filter(Boolean)

      if (segments.length >= 2) {
        const homeDirectory = `${drive}/${segments[0]}/${segments[1]}`
        return { homeDirectory, username: segments[1] }
      }

      if (segments.length === 1) {
        const homeDirectory = `${drive}/${segments[0]}`
        return { homeDirectory, username: segments[0] }
      }

      return { homeDirectory: `${drive}/`, username: undefined }
    }

    const absolute = path.startsWith("/")
    const segments = path.split("/").filter(Boolean)

    if (segments.length >= 2 && (segments[0] === "Users" || segments[0] === "home")) {
      const homeDirectory = `${absolute ? "/" : ""}${segments[0]}/${segments[1]}`
      return { homeDirectory, username: segments[1] }
    }

    if (absolute) {
      if (segments.length === 0) {
        return { homeDirectory: "/", username: undefined }
      }
      const homeDirectory = `/${segments.join("/")}`
      return { homeDirectory, username: segments[segments.length - 1] }
    }

    if (segments.length > 0) {
      const homeDirectory = `/${segments.join("/")}`
      return { homeDirectory, username: segments[segments.length - 1] }
    }

    return { homeDirectory: "/", username: undefined }
  }

  setDirectory(directory: string | undefined) {
    const normalized = this.normalizeCandidatePath(directory) ?? directory
    if (this.currentDirectory !== normalized) {
      markStartupTrace("opencodeClient:setDirectory", {
        previous: this.currentDirectory ?? null,
        next: normalized ?? null,
      })
      forgetOpenCodeTrustDeclines()
    }
    this.currentDirectory = normalized
  }

  getDirectory(): string | undefined {
    return this.currentDirectory
  }

  async withDirectory<T>(directory: string | undefined | null, fn: () => Promise<T>): Promise<T> {
    const runWithContext = async (): Promise<T> => {
      if (directory === undefined || directory === null) {
        return fn()
      }

      const previousDirectory = this.currentDirectory
      const scopedDirectory = this.normalizeCandidatePath(directory) ?? directory
      this.currentDirectory = scopedDirectory
      try {
        return await fn()
      } finally {
        if (this.currentDirectory === scopedDirectory) {
          this.currentDirectory = previousDirectory
        }
      }
    }

    const queuedRun = this.directoryContextQueue.then(runWithContext, runWithContext)
    this.directoryContextQueue = queuedRun.then(
      () => undefined,
      () => undefined,
    )

    return queuedRun
  }


  async getLocation(directory?: string | null): Promise<LocationGetOutput> {
    return call("location.get", () => this.clientFor(directory).location.get())
  }

  async releaseLocation(directory: string): Promise<void> {
    const normalized = this.normalizeCandidatePath(directory)
    if (!normalized) throw new Error("releaseLocation needs a directory")
    await call("debug.location.evict", () => this.getScopedSdkClient(normalized).debug.location.evict())
  }

  async watchFile(directory: string, relativePath: string): Promise<void> {
    await call("file.watch", () => this.clientFor(directory).experimental.file.watch({ path: relativePath }))
  }

  async listImageModels(): Promise<Array<{ value: string; name: string; providerID: string }>> {
    const client = this.clientFor(this.currentDirectory)
    await requireModelCatalogLocations([client], captureRuntimeInstance())
    const models = await call("model.list", () => client.model.list({ types: ["image"] }).then((r) => r.data))
    return models.map((model) => ({ value: `${model.providerID}/${model.modelID}`, name: model.name, providerID: model.providerID }))
  }

  async writeHeapSnapshot(): Promise<{ path: string }> {
    const result = await call("debug.heapDump", () => this.client.debug.heapDump())
    return { path: result.path }
  }

  async listProjects(): Promise<Project[]> {
    const projects = await call("project.list", () => this.clientFor(null).project.list())
    return projects.map(projectProject)
  }

  async getCurrentProject(directory?: string | null): Promise<LocationGetOutput["project"]> {
    const location = await call("location.get", () => this.clientFor(directory).location.get())
    return location.project
  }

  async getVcs(directory?: string | null): Promise<Vcs> {
    return call("vcs.get", () => this.clientFor(directory).vcs.get().then((r) => projectVcs(r.data)))
  }

  async initializeGit(directory: string): Promise<void> {
    return call("vcs.init", () => this.clientFor(directory).vcs.init())
  }

  async getSystemInfo(): Promise<{ homeDirectory: string; username?: string }> {
    const candidates = new Set<string>()
    const addCandidate = (value?: string | null) => {
      const normalized = this.normalizeCandidatePath(value)
      if (normalized) {
        candidates.add(normalized)
      }
    }

    try {
      const location = await this.getLocation()
      addCandidate(location.directory)
      addCandidate(location.project.directory)
    } catch (error) {
      console.debug("Failed to load location info:", error)
    }

    if (!candidates.size) {
      try {
        const sessions = await this.listSessions()
        sessions.forEach((session) => addCandidate(session.directory))
      } catch (error) {
        console.debug("Failed to inspect sessions for system info:", error)
      }
    }

    addCandidate(this.currentDirectory)

    if (typeof window !== "undefined") {
      try {
        addCandidate(window.localStorage.getItem("lastDirectory"))
        addCandidate(window.localStorage.getItem("homeDirectory"))
      } catch {
        // Access to storage failed (e.g. privacy mode)
      }
    }

    if (!candidates.size && typeof process !== "undefined" && typeof process.cwd === "function") {
      addCandidate(process.cwd())
    }

    if (!candidates.size) {
      return { homeDirectory: "/", username: undefined }
    }

    const [primary] = Array.from(candidates)
    return this.deriveHomeDirectory(primary)
  }

  async probeDirectory(directory: string): Promise<boolean> {
    return (await this.getDirectoryAvailability(directory)) === "available"
  }

  async getDirectoryAvailability(directory: string): Promise<DirectoryAvailability> {
    const normalized = this.normalizeCandidatePath(directory)
    if (!normalized) {
      return "unknown"
    }
    return readDirectoryAvailability(normalized)
  }

  async getDirectoryRealPaths(paths: string[]): Promise<Map<string, string>> {
    const realPaths = new Map<string, string>()
    const chunks: string[][] = []
    for (let index = 0; index < paths.length; index += DIRECTORY_AVAILABILITY_BATCH_MAX_PATHS) {
      chunks.push(paths.slice(index, index + DIRECTORY_AVAILABILITY_BATCH_MAX_PATHS))
    }
    await Promise.all(chunks.map(async (chunk) => {
      try {
        const response = await runtimeFetch("/api/fs/directory-stats", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ paths: chunk }),
        })
        const body = directoryStatsSchema.safeParse(await response.json().catch(() => null)).data
        for (const entry of body?.results ?? []) {
          if (entry.realPath) realPaths.set(entry.path, normalizeFsPath(entry.realPath))
        }
      } catch {
        // Transport failure: this chunk's paths stay unresolved.
      }
    }))
    return realPaths
  }

  async getLocationAvailability(directory: string): Promise<DirectoryAvailability> {
    const stat = await this.getDirectoryAvailability(directory)
    if (stat !== "missing") return stat
    try {
      await call("agent.list", () => this.clientFor(this.resolveDirectory(directory)).agent.list())
      return "available"
    } catch (error) {
      return error instanceof Error && isLocationNotFoundError(error) ? "missing" : "unknown"
    }
  }


  async listSessionsPage(options: SessionListOptions = {}): Promise<SessionPage> {
    const directory = options.global ? undefined : this.resolveDirectory(options.directory)
    const client = directory ? this.getScopedSdkClient(directory) : this.client
    const rootsOnly = options.rootsOnly === true && traitsOf(directory).windowedChildren
    const list = (headers?: Record<string, string>) => call("session.list", () =>
      client.session.list({
        directory: directory ? toOpenCodeDirectory(directory) : undefined,
        limit: options.limit ?? DEFAULT_SESSION_PAGE_LIMIT,
        order: options.order,
        search: options.search,
        cursor: options.cursor,
        parentID: rootsOnly ? null : options.parentID,
      }, options.machineId ? { headers: { ...headers, "x-openchamber-machine-head": options.machineId } } : headers ? { headers } : undefined),
    )
    let response: Awaited<ReturnType<typeof list>>
    if (rootsOnly && this.capabilities.has(ROOTS_ONLY_CAPABILITY)) {
      try {
        response = await list({ [ROOTS_ONLY_HEADER]: "1" })
      } catch (error) {
        if (isRelayModeActive()) throw error
        response = await list().catch(() => { throw error })
      }
    } else {
      response = await list()
    }
    const marks = options.global ? sessionPageMarksSchema.safeParse(response).data : undefined
    const projected = response.data.map(projectSession)
    return {
      sessions: rootsOnly ? projected.filter((session) => !isWindowedChildSession(session) || Boolean(session.time?.archived)) : projected,
      cursor: pageCursor(response.cursor),
      ...marks,
    }
  }

  async listSessions(directory?: string | null): Promise<Session[]> {
    const page = await this.listSessionsPage({ directory })
    return page.sessions
  }

  async createSession(
    params?: { id?: string; title?: string; agent?: string; model?: ModelSelection; metadata?: Metadata },
    directory?: string | null,
  ): Promise<Session> {
    const requestDirectory = this.resolveDirectory(directory)
    const info = await call("session.create", () =>
      this.clientFor(directory).session.create({
        id: params?.id,
        title: params?.title,
        agent: params?.agent,
        model: !params?.model || isAutoModel(params.model.providerID, params.model.id) ? undefined : toModelRef(params.model),
        location: requestDirectory ? { directory: toOpenCodeDirectory(requestDirectory) } : undefined,
        metadata: params?.metadata,
      }),
    )
    return projectSession(info)
  }

  async getSession(id: string, directory?: string | null, signal?: AbortSignal): Promise<Session> {
    const info = await call("session.get", () => this.clientFor(directory).session.get({ sessionID: id }, { signal }))
    return projectSession(info)
  }

  // external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/core/src/session A moved session can retain a stale directory-scoped copy; resolving its directory needs an unscoped read.
  async getSessionUnscoped(id: string): Promise<Session> {
    const info = await call("session.get", () => this.client.session.get({ sessionID: id }))
    return projectSession(info)
  }

  async deleteSession(id: string, directory?: string | null): Promise<boolean> {
    await call("session.remove", () => this.clientFor(directory).session.remove({ sessionID: id }))
    return true
  }

  async renameSession(id: string, title: string, directory?: string | null): Promise<void> {
    await call("session.update", () => this.clientFor(directory).session.update({ sessionID: id, title }))
  }

  async setSessionPermissions(id: string, permissions: NonNullable<Session["permissions"]>, directory?: string | null): Promise<void> {
    await call("session.update", () => this.clientFor(directory).session.update({ sessionID: id, permissions }))
  }

  async viewSession(id: string, idle: number, directory?: string | null): Promise<void> {
    await call("session.view", () => this.clientFor(directory).session.view({ sessionID: id, idle }))
  }

  async moveSession(id: string, toDirectory: string, options?: { delivery?: SessionInboxDelivery; fromDirectory?: string | null }): Promise<void> {
    const directory = this.normalizeCandidatePath(toDirectory) ?? toDirectory
    await call("session.move", () =>
      (options?.fromDirectory && traitsOf(options.fromDirectory).ownServer ? this.getScopedSdkClient(options.fromDirectory) : this.client).session.move({ sessionID: id, directory: toOpenCodeDirectory(directory), delivery: options?.delivery }),
    )
  }

  async switchSessionModel(id: string, model: ModelSelection, directory?: string | null): Promise<void> {
    await call("session.switchModel", () => this.clientFor(directory).session.switchModel({ sessionID: id, model: toModelRef(model) }))
  }

  async switchSessionAgent(id: string, agent: string, directory?: string | null): Promise<void> {
    await call("session.switchAgent", () => this.clientFor(directory).session.switchAgent({ sessionID: id, agent }))
  }

  // external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/server/src/handlers/message.ts OpenCode supplies next on every nonempty page; a short page is terminal.
  async getSessionMessages(
    id: string,
    options?: { limit?: number; cursor?: string; order?: "asc" | "desc"; partShells?: boolean; coldWindow?: boolean },
    directory?: string | null,
  ): Promise<MessagePage> {
    const location = this.resolveDirectory(directory)
    const client = this.clientFor(location)
    const isCurrent = captureRuntimeInstance()
    const list = (headers?: Record<string, string>) => call("message.list", () =>
      client.message.list(
        {
          sessionID: id,
          limit: options?.limit,
          cursor: options?.cursor,
          order: options?.cursor ? undefined : options?.order,
        },
        headers ? { headers } : undefined,
      ),
    )
    let shells: string | undefined
    if (options?.partShells) {
      shells = await this.capabilities.messageShellsVersion(PART_SHELLS_VERSION, options.coldWindow, location)
      if (!isCurrent()) throw new Error("Runtime instance changed")
    }
    let response: Awaited<ReturnType<typeof list>>
    if (shells) {
      try {
        response = await list({ [PART_SHELLS_HEADER]: shells })
      } catch (error) {
        if (isRelayModeActive() || !isCurrent()) throw error
        response = await list().catch(() => { throw error })
        if (isCurrent()) this.capabilities.rejectMessageShells(location)
      }
    } else {
      response = await list()
    }
    const items = projectMessages(response.data, id).map(({ message, parts }) => ({ info: message, parts }))
    const lastPage = !("openchamberColdWindow" in response && response.openchamberColdWindow === true) && options?.limit !== undefined && items.length < options.limit
    return {
      items,
      cursor: pageCursor({ ...response.cursor, next: lastPage ? undefined : response.cursor.next }),
    }
  }

  async getSessionInbox(
    id: string,
    directory?: string | null,
  ): Promise<readonly PendingInboxMessage[]> {
    const items = await call("session.inbox.list", () =>
      this.clientFor(directory).session.inbox.list({ sessionID: id }),
    )
    return items.flatMap((item) => {
      const projected = projectInboxMessage(item, { sessionID: id, messageID: item.id, created: item.time.created })
      return projected ? [projected] : []
    })
  }

  learnMessagePageShellsSupport(): void {
    this.capabilities.learn()
  }

  supportsSessionWindow(): Promise<boolean> {
    return this.capabilities.supports(ROOTS_ONLY_CAPABILITY)
  }

  async getSessionMessage(id: string, messageID: string, directory?: string | null): Promise<{ info: Message; parts: Part[] }> {
    const info = await call("session.message.get", () => this.clientFor(directory).session.message.get({ sessionID: id, messageID }))
    const [projected] = projectMessages([info], id)
    return { info: projected.message, parts: projected.parts }
  }

  async getToolContentMessage(id: string, messageID: string, directory: string): Promise<{ info: Message; parts: Part[] }> {
    const runtimeKey = getRuntimeKey()
    const info = await readMessageThroughAncestors(id, {
      readMessage: (sessionID) => call("session.message.get", () => this.clientFor(directory).session.message.get({ sessionID, messageID })),
      readParentID: async (sessionID) => (await this.getSession(sessionID, directory)).parentID,
      isNotFound: isOpencodeNotFound,
      isCurrent: () => getRuntimeKey() === runtimeKey,
    })
    const [projected] = projectMessages([info], id)
    return { info: projected.message, parts: projected.parts }
  }

  private shouldNormalizeToTextPlain(mime: string): boolean {
    if (!mime) return false

    const lowerMime = mime.toLowerCase()

    if (lowerMime.startsWith("text/") && lowerMime !== "text/plain") {
      return true
    }

    const textBasedTypes = [
      "application/json",
      "application/xml",
      "application/javascript",
      "application/typescript",
      "application/x-yaml",
      "application/yaml",
      "application/toml",
      "application/x-sh",
      "application/x-shellscript",
      "application/octet-stream",
      "image/svg+xml",
    ]

    return textBasedTypes.includes(lowerMime)
  }

  private isHeicMime(mime: string): boolean {
    if (!mime) return false
    const lowerMime = mime.toLowerCase()
    return lowerMime === "image/heic" || lowerMime === "image/heif"
  }

  private async convertHeicToJpeg(file: { mime: string; filename?: string; url: string }): Promise<{ mime: string; filename?: string; url: string }> {
    try {
      const heic2any = (await import("heic2any")).default

      const commaIndex = file.url.indexOf(",")
      if (commaIndex === -1) return file

      const base64Data = file.url.substring(commaIndex + 1)
      const binaryString = atob(base64Data)
      const bytes = new Uint8Array(binaryString.length)
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i)
      }
      const heicBlob = new Blob([bytes], { type: file.mime })

      const jpegBlob = (await heic2any({
        blob: heicBlob,
        toType: "image/jpeg",
        quality: 0.9,
      })) as Blob

      const jpegDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result as string)
        reader.onerror = reject
        reader.readAsDataURL(jpegBlob)
      })

      let newFilename = file.filename
      if (newFilename) {
        newFilename = newFilename.replace(/\.heic$/i, ".jpg").replace(/\.heif$/i, ".jpg")
      }

      return {
        mime: "image/jpeg",
        filename: newFilename,
        url: jpegDataUrl,
      }
    } catch (error) {
      console.warn("Failed to convert HEIC to JPEG:", error)
      return file
    }
  }

  private async normalizeFilePart(file: { mime: string; filename?: string; url: string }): Promise<{ mime: string; filename?: string; url: string }> {
    if (this.isHeicMime(file.mime)) {
      return this.convertHeicToJpeg(file)
    }

    if (!this.shouldNormalizeToTextPlain(file.mime)) {
      return file
    }

    let normalizedUrl = file.url

    if (file.url.startsWith("data:")) {
      const commaIndex = file.url.indexOf(",")
      if (commaIndex !== -1) {
        const meta = file.url.substring(5, commaIndex)
        const content = file.url.substring(commaIndex)

        const newMeta = meta.replace(/^[^;,]+/, "text/plain")
        normalizedUrl = `data:${newMeta}${content}`
      }
    }

    return {
      mime: "text/plain",
      filename: file.filename,
      url: normalizedUrl,
    }
  }

  private async toPromptFile(file: FileInputLite): Promise<{ uri: string; name?: string }> {
    const normalized = await this.normalizeFilePart(file)
    return { uri: normalized.url, name: normalized.filename }
  }

  async applySendSelection(
    sessionID: string,
    selection: { model?: ModelSelection; agent?: string },
    directory: string | null | undefined,
    runtime: string | undefined | (() => void),
  ): Promise<void> {
    const assertCanSend = typeof runtime === "function" ? runtime : () => this.assertRuntimeUnchanged(runtime)
    if (selection.agent) {
      assertCanSend()
      await this.assertAgentAvailable(selection.agent, directory)
    }
    if (selection.model) {
      assertCanSend()
      await this.switchSessionModel(sessionID, selection.model, directory)
    }
    if (selection.agent) {
      assertCanSend()
      await this.switchSessionAgent(sessionID, selection.agent, directory)
    }
    assertCanSend()
  }

  private async assertAgentAvailable(agent: string, directory: string | null | undefined): Promise<void> {
    let agents: Agent[]
    try {
      agents = await this.listAgents(directory)
    } catch (error) {
      console.warn("[opencode] could not check the agent before sending:", error)
      return
    }
    if (agents.length === 0 || agents.some((entry) => entry.id === agent)) return
    throw new AgentUnavailableError(agent, this.resolveDirectory(directory))
  }

  async sendMessage(params: {
    runtimeKey?: string
    id: string
    model?: ModelSelection
    agent?: string
    resolveSelection?: () => Promise<{ model?: ModelSelection; agent?: string }>
    providerID: string
    text: string
    files?: Array<FileInputLite>
    context?: SyntheticContextInput[]
    messageId?: string
    agentMentions?: Array<{ name: string; source?: { value: string; start: number; end: number } }>
    metadata?: Metadata
    delivery?: SessionInboxDelivery
    directory?: string | null
    skills?: SkillMentions
    beforeSend?: () => void | Promise<void>
    commitRevert?: () => Promise<void>
  }): Promise<string> {
    const { assertCanSend, isCurrent } = captureSendRuntime(params.runtimeKey)

    const context = (params.context ?? [])
      .filter((item) => item.text.trim())
      .map((item) => ({ ...item, id: item.id ?? ascendingId("msg") }))
    const messageId = params.messageId ?? ascendingId("msg")
    const files = await Promise.all((params.files ?? []).map((file) => this.toPromptFile(file)))
    const agents = (params.agentMentions ?? [])
      .filter((mention) => !!mention?.name)
      .map((mention) => ({
        name: mention.name,
        mention: mention.source ? { start: mention.source.start, end: mention.source.end, text: mention.source.value } : undefined,
      }))

    if (!params.text.trim() && files.length === 0 && (params.context?.length ?? 0) === 0) {
      throw new Error("Message must have at least one part (text or file)")
    }

    assertProviderCircuitClosed(params.providerID)

    let commitRevert = params.commitRevert
    const admitSynthetic = async (item: SyntheticContextInput) => {
      assertCanSend()
      if (commitRevert) {
        await commitRevert()
        commitRevert = undefined
        assertCanSend()
      }
      await call("session.synthetic", () =>
        this.clientFor(params.directory).session.synthetic({
          sessionID: params.id,
          id: noteSentMessage(item.id ?? ascendingId("msg")),
          text: item.text,
          description: item.description,
          metadata: item.metadata ? toJsonRecord(item.metadata) : undefined,
          delivery: params.delivery,
          resume: false,
        }),
      )
    }
    const prompt = async (skills: readonly SkillAttachmentRef[]) => {
      assertCanSend()
      await params.beforeSend?.()
      return resendWhileUndelivered(params.id, () => call("session.prompt", () =>
        this.clientFor(params.directory).session.prompt({
          sessionID: params.id,
          id: messageId,
          text: params.text,
          files: files.length > 0 ? files : undefined,
          agents: agents.length > 0 ? agents : undefined,
          skills: skills.length > 0 ? skills.map((skill) => ({ id: skill.id })) : undefined,
          metadata: params.metadata,
          delivery: params.delivery,
        }),
      ), assertCanSend)
    }

    try {
      await inSessionSendOrder(params.id, isCurrent, async () => {
        const selection = params.resolveSelection ? await params.resolveSelection() : { model: params.model, agent: params.agent }
        await this.applySendSelection(params.id, selection, params.directory, assertCanSend)
        const skills = await this.resolveSkillMentions(params.skills?.names ?? [], params.directory)
        const unresolvedInstruction = params.skills?.instructionFor(skills.unresolved) ?? null
        for (const item of context) {
          await admitSynthetic(item)
        }
        if (unresolvedInstruction) await admitSynthetic({ id: params.skills?.instructionId?.(skills.unresolved), text: unresolvedInstruction })
        try {
          await prompt(skills.attached)
        } catch (error) {
          if (skills.attached.length === 0 || !(error instanceof OpencodeApiError) || !isSkillNotFound(error)) throw error
          const missing = skills.attached.map((skill) => skill.name)
          const instruction = params.skills?.instructionFor(missing) ?? null
          if (instruction) await admitSynthetic({ id: params.skills?.instructionId?.(missing), text: instruction })
          await prompt([])
        }
      })
    } catch (error) {
      if (!(error instanceof AgentUnavailableError) && !(error instanceof Error && isDefiniteTransportFailure(error))) {
        recordProviderError(params.providerID, error instanceof OpencodeApiError ? error.status : undefined)
      }
      throw error
    }

    recordProviderSuccess(params.providerID)
    return messageId
  }

  async sendCommand(params: {
    runtimeKey?: string
    id: string
    model?: ModelSelection
    agent?: string
    resolveSelection?: () => Promise<{ model?: ModelSelection; agent?: string }>
    command: string
    arguments?: string
    files?: Array<FileInputLite>
    context?: SyntheticContextInput[]
    delivery?: SessionInboxDelivery
    directory?: string | null
    beforeSend?: () => void | Promise<void>
    commitRevert?: () => Promise<void>
  }): Promise<void> {
    const { assertCanSend, isCurrent } = captureSendRuntime(params.runtimeKey)
    const files = await Promise.all((params.files ?? []).map((file) => this.toPromptFile(file)))
    await inSessionSendOrder(params.id, isCurrent, async () => {
      const selection = params.resolveSelection ? await params.resolveSelection() : { model: params.model, agent: params.agent }
      await this.applySendSelection(params.id, selection, params.directory, assertCanSend)
      const context = (params.context ?? []).filter((item) => item.text.trim())
      if (context.length > 0 && params.commitRevert) {
        assertCanSend()
        await params.commitRevert()
      }
      for (const item of context) {
        assertCanSend()
        await call("session.synthetic", () =>
          this.clientFor(params.directory).session.synthetic({
            sessionID: params.id,
            id: item.id,
            text: item.text,
            description: item.description,
            metadata: item.metadata ? toJsonRecord(item.metadata) : undefined,
            delivery: params.delivery,
            resume: false,
          }),
        )
      }
      assertCanSend()
      await params.beforeSend?.()
      await call("session.command", () =>
        this.clientFor(params.directory).session.command({
          sessionID: params.id,
          name: params.command,
          text: params.arguments ?? "",
          files: files.length > 0 ? files : undefined,
          delivery: params.delivery,
        }),
      )
    })
  }

  async abortSession(id: string, directory?: string | null, options?: { resume?: boolean }): Promise<boolean> {
    stopPendingResends(id)
    const result = await call("session.interrupt", () => this.clientFor(directory).session.interrupt({ sessionID: id, resume: options?.resume }))
    return result.interrupted
  }

  async backgroundSessionWork(id: string, directory?: string | null): Promise<void> {
    await call("session.background", () => this.clientFor(directory).session.background({ sessionID: id }))
  }

  async resumeWithSyntheticInput(params: {
    runtimeKey: string
    id: string
    sessionId: string
    directory?: string | null
    text: string
    metadata: Metadata
  }): Promise<void> {
    this.assertRuntimeUnchanged(params.runtimeKey)
    await call("session.synthetic", () =>
      this.clientFor(params.directory).session.synthetic({
        sessionID: params.sessionId,
        id: params.id,
        text: params.text,
        metadata: params.metadata,
        resume: true,
      }),
    )
  }

  async addSessionNote(params: {
    runtimeKey: string
    sessionId: string
    directory?: string | null
    text: string
    metadata: Metadata
  }): Promise<void> {
    this.assertRuntimeUnchanged(params.runtimeKey)
    await call("session.synthetic", () =>
      this.clientFor(params.directory).session.synthetic({
        sessionID: params.sessionId,
        text: params.text,
        metadata: params.metadata,
        resume: false,
      }),
    )
  }

  async shellSession(params: {
    runtimeKey?: string
    sessionId: string
    command: string
    messageId?: string
    directory?: string | null
  }): Promise<string> {
    this.assertRuntimeUnchanged(params.runtimeKey)
    const id = params.messageId ?? ascendingId("msg")
    await call("session.shell", () =>
      this.clientFor(params.directory).session.shell({ sessionID: params.sessionId, id, command: params.command }),
    )
    return id
  }

  async readRevertRestorePaths(sessionId: string, messageId: string | null, directory?: string | null): Promise<{ directory: string; files: string[] }> {
    const isCurrent = captureRuntimeInstance()
    const session = await this.getSession(sessionId, directory)
    if (!isCurrent()) throw new Error("Runtime changed while reading the revert")
    const files = new Set(session.revert?.snapshot ? session.revert.files?.map(({ file }) => file) : undefined)
    if (messageId !== null) {
      // The server plans by stored message sequence. Read unshelled pages and
      // stop at the exact boundary sent to stage, even if it is a context row.
      const boundary = await findMessagePageItem(sessionId, ({ info }) => {
        if (info.id === messageId) return true
        if (info.role === "assistant" && info.snapshot?.start) {
          for (const file of info.snapshot.files ?? []) files.add(file)
        }
        return false
      }, { order: "desc", requireComplete: true, isCurrent }, directory)
      if (!boundary) throw new Error("Session history changed while reading the revert")
    }
    return { directory: session.directory, files: [...files] }
  }

  async stageRevert(sessionId: string, messageId: string, options?: { files?: boolean; directory?: string | null }): Promise<SessionRevert> {
    return call("session.revert.stage", () =>
      this.clientFor(options?.directory).session.revert.stage({
        sessionID: sessionId,
        messageID: messageId,
        files: options?.files,
      }),
    )
  }

  async clearRevert(sessionId: string, directory?: string | null): Promise<void> {
    await call("session.revert.clear", () => this.clientFor(directory).session.revert.clear({ sessionID: sessionId }))
  }

  async commitRevert(sessionId: string, directory?: string | null): Promise<void> {
    await call("session.revert.commit", () => this.clientFor(directory).session.revert.commit({ sessionID: sessionId }))
  }

  async compactSession(sessionId: string, directory?: string | null): Promise<void> {
    await call("session.compact", () => this.clientFor(directory).session.compact({ sessionID: sessionId }))
  }

  async forkSession(sessionId: string, options?: { before?: string; directory?: string | null }): Promise<Session> {
    const info = await call("session.fork", () =>
      this.clientFor(options?.directory).session.fork({ sessionID: sessionId, before: options?.before }),
    )
    return projectSession(info)
  }

  async getActiveSessionStatuses(directory?: string | null): Promise<Record<string, SessionStatus> | null> {
    try {
      const client = traitsOf(directory).ownServer && directory ? this.getScopedSdkClient(directory) : this.client
      const active = activeSessionSnapshotSchema.parse(await call("session.active", () => client.session.active()))
      const statuses: Record<string, SessionStatus> = {}
      for (const sessionID of Object.keys(active)) statuses[sessionID] = { type: "busy" }
      return statuses
    } catch {
      return null
    }
  }

  async getHostSessionStatusSnapshot(machines?: ReadonlySet<string>): Promise<HostSessionStatusSnapshot | null> {
    try {
      const response = await runtimeFetch('/api/sessions/status', {
        ...(machines ? { query: { machines: [...machines].join(',') } } : {}),
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        return null;
      }
      const parsed = hostSessionStatusSnapshotSchema.safeParse(await response.json().catch(() => null));
      return parsed.success ? parsed.data : null;
    } catch {
      return null;
    }
  }

  async getWebServerSessionActivity(): Promise<Record<string, { type: string }> | null> {
    try {
      const response = await runtimeFetch("/api/session-activity", {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      })

      if (!response.ok) {
        return null
      }

      const data = await response.json().catch(() => null)
      if (!data || typeof data !== "object") {
        return null
      }

      return data as Record<string, { type: string }>
    } catch {
      return null
    }
  }

  async generateSessionText(sessionId: string, prompt: string, directory?: string | null): Promise<string> {
    const result = await call("session.generate", () =>
      this.clientFor(directory).session.generate({ sessionID: sessionId, prompt }),
    )
    return result.text
  }

  async getSessionTurnDiff(
    sessionId: string,
    options?: { from?: string; to?: string; context?: number; directory?: string | null },
  ): Promise<FileDiffInfo[]> {
    const { from, to, context } = options ?? {}
    const input: SessionDiffInput = { sessionID: sessionId, from, to, context }
    const result = await call("session.diff", () => this.clientFor(options?.directory).session.diff(input))
    return [...result]
  }

  async generateText(prompt: string, options?: { model?: ModelSelection; directory?: string | null }): Promise<string> {
    const result = await call("generate.text", () =>
      this.clientFor(options?.directory).experimental.generate.text({ prompt, model: options?.model ? toModelRef(options.model) : undefined }),
    )
    return result.text
  }


  async replyToPermission(
    sessionID: string,
    requestID: string,
    reply: PermissionReply,
    options?: { message?: string; directory?: string | null },
  ): Promise<boolean> {
    await call("permission.reply", () =>
      this.clientFor(options?.directory).permission.reply({
        sessionID,
        requestID,
        decision: reply,
        message: options?.message,
      }),
    )
    return true
  }

  async fetchPermission(sessionID: string, requestID: string, directory?: string | null): Promise<FetchPermissionResult> {
    try {
      const permission = await call("permission.get", () => this.clientFor(directory).permission.get({ sessionID, requestID }))
      return { state: "ok", permission }
    } catch (error) {
      if (isOpencodeNotFound(error)) return { state: "resolved" }
      return { state: "unknown" }
    }
  }

  async listPendingPermissions(options?: PendingRequestListOptions): Promise<PermissionRequest[]> {
    const directories = this.uniqueDirectories(options?.directories)
    const lists = await Promise.all(
      directories.map((directory) =>
        call("permission.request.list", () =>
          this.getScopedSdkClient(directory).permission.request.list().then((r) => r.data),
        ),
      ),
    )
    return dedupeById(lists)
  }


  async replyToForm(sessionID: string, formID: string, answer: FormAnswer, directory?: string | null): Promise<boolean> {
    await call("session.form.reply", () => this.clientFor(directory).session.form.reply({ sessionID, formID, answer }))
    return true
  }

  async cancelForm(sessionID: string, formID: string, directory?: string | null, message?: string): Promise<boolean> {
    await call("session.form.cancel", () => this.clientFor(directory).session.form.cancel({ sessionID, formID, message }))
    return true
  }

  async listPendingForms(options?: PendingRequestListOptions): Promise<FormInfo[]> {
    const directories = this.uniqueDirectories(options?.directories)
    const lists = await Promise.all(
      directories.map((directory) =>
        call("form.list", () =>
          this.getScopedSdkClient(directory).form.list().then((r) => r.data),
        ),
      ),
    )
    return dedupeById(lists)
  }


  async listRunningImageJobs(): Promise<RunningImageJob[] | null> {
    try {
      const jobs = await call("job.list", () => this.client.experimental.job.list({ kind: "image", status: "running" }))
      return jobs.flatMap((job) => runningImageJobFromWire(job) ?? [])
    } catch (error) {
      if (isOpencodeNotFound(error)) return null
      throw error
    }
  }

  async listRunningShells(directory: string): Promise<{ directory: string; shells: RunningShell[] }> {
    const response = await call("shell.list", () => this.clientFor(directory).shell.list())
    return {
      directory: response.location.directory ?? directory,
      shells: response.data.flatMap((info) => runningShellFromWire(info) ?? []),
    }
  }

  async readShellOutput(
    shellID: string,
    directory: string,
    cursor?: number,
    tailBytes = SHELL_OUTPUT_TAIL_BYTES,
  ): Promise<{ output: string; cursor: number; skipped: boolean }> {
    const client = this.clientFor(directory)
    let start = cursor
    if (start === undefined) {
      const end = await call("shell.output", () => client.shell.output({ id: shellID, cursor: Number.MAX_SAFE_INTEGER }).then((r) => r.data))
      start = Math.max(0, end.size - tailBytes)
    }
    const page = await call("shell.output", () => client.shell.output({ id: shellID, cursor: start, limit: tailBytes }).then((r) => r.data))
    return { output: page.output, cursor: page.cursor, skipped: cursor === undefined && start > 0 }
  }

  async stopBackgroundShells(params: {
    sessionID: string
    sessionDirectory?: string | null
    shells: readonly [ShellToStop, ...ShellToStop[]]
  }): Promise<void> {
    const ownsRuntime = captureRuntimeInstance()
    const note = shellCancellationNote(params.shells)
    // external: https://github.com/anomalyco/opencode/blob/v2.4.1/packages/protocol/src/groups/job.ts job.cancel (2.4.0) reports an agent's command as cancelled; a command the user ran is no job, and a server without job.list (before 2.3) or job.cancel (before 2.4) gets its shells removed.
    const jobs = await this.clientFor(params.sessionDirectory).experimental.job.list({ status: "running" })
      .then((running) => new Set(running.map((job) => job.id)), () => new Set<string>())
    const ensureRuntime = () => { if (!ownsRuntime()) throw new Error("Commands were not stopped because the runtime changed.") }
    ensureRuntime()
    await call("session.synthetic", () =>
      this.clientFor(params.sessionDirectory).session.synthetic({
        sessionID: params.sessionID,
        text: note.text,
        description: note.description,
        metadata: note.metadata,
        resume: false,
      }),
    )
    ensureRuntime()
    const remove = async (shell: ShellToStop) => { ensureRuntime(); return call("shell.remove", () => this.clientFor(shell.shellDirectory).shell.remove({ id: shell.shellID })) }
    const removals = await Promise.allSettled(params.shells.map((shell) => (jobs.has(shell.shellID)
      ? this.clientFor(shell.shellDirectory).experimental.job.cancel({ id: shell.shellID }).catch(() => remove(shell))
      : remove(shell))))
    const failure = removals.find((result) => result.status === "rejected")
    if (failure) throw failure.reason
  }

  async stopSubagent(params: {
    sessionID: string
    directory?: string | null
    childSessionID: string
    description: string | undefined
  }): Promise<void> {
    const note = subagentCancellationNote({ childSessionID: params.childSessionID, description: params.description })
    await call("session.synthetic", () =>
      this.clientFor(params.directory).session.synthetic({
        sessionID: params.sessionID,
        text: note.text,
        description: note.description,
        metadata: note.metadata,
        resume: false,
      }),
    )
    await this.abortSession(params.childSessionID, params.directory)
  }

  private uniqueDirectories(entries: Array<string | null | undefined> | undefined): string[] {
    const unique = new Set<string>()
    for (const entry of entries ?? []) {
      const normalized = this.normalizeCandidatePath(entry)
      if (normalized) unique.add(normalized)
    }
    return [...unique]
  }


  clearConfigCache(): void {
    this.configCacheGeneration += 1
    this.configInFlight.clear()
    this.configCache.clear()
  }

  async getProviderPolicyConfig(directory: string | null) {
    const entries = await call("config.get", () => this.clientFor(directory).config.get())
    return readProviderPolicyConfig(entries)
  }

  async getIntegrationPolicies(directory?: string | null): Promise<IntegrationPolicy[]> {
    const entries = await call("config.get", () => this.clientFor(directory).config.get())
    return readIntegrationPolicies(entries)
  }

  async getConfig(directory?: string | null): Promise<Config> {
    const effectiveDirectory = this.resolveDirectory(directory)
    const key = effectiveDirectory ?? ""
    const cached = this.configCache.get(key)
    if (cached && cached.expiresAt > Date.now()) {
      markStartupTrace("opencodeClient.getConfig:cacheHit", { directory: effectiveDirectory ?? null })
      return cached.config
    }

    const existing = this.configInFlight.get(key)
    if (existing) {
      markStartupTrace("opencodeClient.getConfig:deduped", { directory: effectiveDirectory ?? null })
      return existing
    }

    const generation = this.configCacheGeneration
    const request = (async () => {
      markStartupTrace("opencodeClient.getConfig:start", { directory: effectiveDirectory ?? null })
      const started = typeof performance !== "undefined" ? performance.now() : Date.now()
      const entries = await call("config.get", () => this.clientFor(effectiveDirectory).config.get())
      const config = mergeConfigDocuments(entries)
      const ended = typeof performance !== "undefined" ? performance.now() : Date.now()
      markStartupTrace("opencodeClient.getConfig:end", {
        directory: effectiveDirectory ?? null,
        durationMs: Math.round(ended - started),
      })
      if (generation === this.configCacheGeneration) {
        this.configCache.set(key, { config, expiresAt: Date.now() + CONFIG_CACHE_TTL_MS })
      }
      return config
    })()

    this.configInFlight.set(key, request)
    try {
      return await request
    } finally {
      if (this.configInFlight.get(key) === request) {
        this.configInFlight.delete(key)
      }
    }
  }

  async getProviders(): Promise<ProviderCatalog> {
    return this.getProvidersForConfig(this.currentDirectory)
  }

  async getProvidersForConfig(directory?: string | null, options?: { fresh?: boolean }): Promise<ProviderCatalog> {
    const isCurrent = captureRuntimeInstance()
    const effectiveDirectory = directory === null ? null : this.resolveDirectory(directory)
    const key = effectiveDirectory ?? ""

    let existing = this.providerCatalogInFlight.get(key)
    if (existing && options?.fresh) {
      await existing.catch(() => undefined)
      if (!isCurrent()) throw new Error("Runtime instance changed")
      existing = this.providerCatalogInFlight.get(key)
    }
    if (existing) {
      return existing
    }

    const request = (async () => {
      const providerClient = traitsOf(effectiveDirectory).catalog === "host-project" ? this.hostClientOfSpace(effectiveDirectory ?? undefined) : this.clientFor(effectiveDirectory)
      const client = isSpaceDirectoryStopped(effectiveDirectory) ? providerClient : this.clientFor(effectiveDirectory)
      await requireModelCatalogLocations([client, providerClient], isCurrent)
      const [models, fallback, providers] = await Promise.all([
        call("model.list", () => client.model.list({ types: ["chat", "image"] }).then((r) => r.data)),
        call("model.default", () => client.model.default().then((r) => r.data)).catch(() => undefined),
        call("provider.list", () => providerClient.provider.list().then((r) => r.data)),
      ])
      return projectProviderCatalog(models, fallback, providers)
    })()

    this.providerCatalogInFlight.set(key, request)
    try {
      return await request
    } finally {
      if (this.providerCatalogInFlight.get(key) === request) this.providerCatalogInFlight.delete(key)
    }
  }

  async listAgents(directory?: string | null): Promise<Agent[]> {
    const effectiveDirectory = directory === null ? null : this.resolveDirectory(directory)
    const key = effectiveDirectory ?? ""

    const existing = this.listAgentsInFlight.get(key)
    if (existing) return existing

    const request = call("agent.list", () => readFolderAgents(this.clientFor(effectiveDirectory), captureRuntimeInstance()).then((agents) => agents.map(projectAgent)))

    this.listAgentsInFlight.set(key, request)
    try {
      return await request
    } finally {
      if (this.listAgentsInFlight.get(key) === request) this.listAgentsInFlight.delete(key)
    }
  }

  invalidateAgentList(directory?: string | null): void {
    const effectiveDirectory = this.resolveDirectory(directory)
    const key = effectiveDirectory ?? ""
    this.listAgentsInFlight.delete(key)
  }

  clearAgentListRequests(): void {
    this.listAgentsInFlight.clear()
  }

  clearProviderCatalogRequests(): void {
    this.providerCatalogInFlight.clear()
  }

  async listCommands(directory?: string | null, signal?: AbortSignal): Promise<Command[]> {
    return call("command.list", () => this.clientFor(directory).command.list(undefined, { signal }).then((r) => r.data))
  }

  async listSkills(directory?: string | null): Promise<Skill[]> {
    return call("skill.list", () => this.clientFor(directory).skill.list().then((r) => r.data))
  }

  private async resolveSkillMentions(
    names: readonly string[],
    directory?: string | null,
  ): Promise<{ attached: SkillAttachmentRef[]; unresolved: string[] }> {
    if (names.length === 0) return { attached: [], unresolved: [] }
    let known: Skill[]
    try {
      const isCurrent = captureRuntimeInstance()
      await waitForLocationPlugins(this.clientFor(directory), isCurrent)
      if (!isCurrent()) throw new Error("Runtime instance changed")
      known = await this.listSkills(directory)
    } catch (error) {
      console.warn("[opencode] Could not list skills; naming them in an instruction instead:", error)
      return { attached: [], unresolved: [...names] }
    }
    return matchSkillMentions(names, known)
  }

  async listMcpServers(directory?: string | null): Promise<McpServerStatus[]> {
    return call("mcp.list", () => this.clientFor(directory).mcp.list().then((r) => r.data))
  }

  async connectMcpServer(server: string, directory?: string | null): Promise<void> {
    await call("mcp.connect", () => this.clientFor(directory).experimental.mcp.connect({ server }))
  }

  async disconnectMcpServer(server: string, directory?: string | null): Promise<void> {
    await call("mcp.disconnect", () => this.clientFor(directory).experimental.mcp.disconnect({ server }))
  }

  async checkHealth(): Promise<boolean> {
    return (await this.probeHealth()) === "healthy"
  }

  async probeHealth(options?: { waitMs?: number }): Promise<OpencodeHealthProbe> {
    const waitMs = Math.max(0, Math.floor(options?.waitMs ?? 0))
    const normalizedBase = this.baseUrl.endsWith("/") ? this.baseUrl.replace(/\/+$/, "") : this.baseUrl
    const healthUrl =
      normalizedBase === "/api" || normalizedBase.endsWith("/api") ? "/api/opencode/health" : `${normalizedBase}/opencode/health`
    markStartupTrace("opencodeClient.checkHealth:url", { baseUrl: this.baseUrl, healthUrl })
    let response: Response
    try {
      const timeout = createTimeoutSignal(OPENCODE_HEALTH_TIMEOUT_MS + waitMs)
      response = await runtimeFetch(healthUrl, {
        signal: timeout.signal,
        ...(waitMs > 0 ? { query: { wait: String(waitMs) } } : {}),
      }).finally(timeout.cleanup)
    } catch {
      return "unreachable"
    }
    markStartupTrace("opencodeClient.checkHealth:response", { status: response.status })
    if (response.status === 502 || response.status === 504) {
      return "unreachable"
    }
    if (!response.ok) {
      return "unhealthy"
    }
    try {
      const healthData = await response.json()
      markStartupTrace("opencodeClient.checkHealth:result", { healthy: healthData?.healthy })
      return healthData?.healthy === true ? "healthy" : "unhealthy"
    } catch {
      return "unhealthy"
    }
  }


  async writeOpenCodeTempFiles(
    directory: string | null | undefined,
    files: readonly TempFileSource[],
    options?: { isCurrentRuntime?: () => boolean },
  ): Promise<TempFileResult[]> {
    const assertCurrent = () => {
      if (options?.isCurrentRuntime && !options.isCurrentRuntime()) throw new Error("The file was not saved because the runtime changed.")
    }
    assertCurrent()
    const client = this.clientFor(directory)
    const info = await call("server.info", () => client.server.info())
    return writeTempFiles(info.paths.tmp, files, assertCurrent, async (path, payload) => (
      (await call("file.write", () => client.experimental.file.write({ path, payload }))).data.path
    ))
  }


  async createDirectory(
    dirPath: string,
    options?: { allowOutsideWorkspace?: boolean; asProject?: boolean },
  ): Promise<{ success: boolean; path: string }> {
    const desktopFiles = getDesktopFilesApi()
    if (desktopFiles?.createDirectory) {
      try {
        return await desktopFiles.createDirectory(dirPath)
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(message || "Failed to create directory")
      }
    }

    if (options?.asProject) {
      const response = await runtimeFetch('/api/openchamber/directory', {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ path: dirPath, create: true }),
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({ error: "Failed to create project directory" }))
        throw new Error(error.error || "Failed to create project directory")
      }

      const result = await response.json()
      return { success: true, path: result.path }
    }

    const payload = {
      path: dirPath,
      ...(options?.allowOutsideWorkspace ? { allowOutsideWorkspace: true } : {}),
    }

    const response = await runtimeFetch(`${this.baseUrl}/fs/mkdir`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    })

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: "Failed to create directory" }))
      throw new Error(error.error || "Failed to create directory")
    }

    const result = await response.json()
    return result
  }

  async cloneRepository(input: { remoteUrl: string; destinationPath: string; gitIdentityId?: string | null }): Promise<{ success: boolean; path: string; output?: string }> {
    const response = await runtimeFetch(`${this.baseUrl}/fs/clone`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(input),
    })

    if (!response.ok) {
      const error = await response.json().catch(() => ({ error: "Failed to clone repository" }))
      throw new Error(error.error || "Failed to clone repository")
    }

    return await response.json()
  }

  async listLocalDirectory(directoryPath: string | null | undefined, options?: { respectGitignore?: boolean }): Promise<FilesystemEntry[]> {
    const normalizedDirectoryPath = typeof directoryPath === "string" ? normalizeFsPath(directoryPath.trim()) : ""
    const cacheKey = `${normalizedDirectoryPath}|${options?.respectGitignore ? "1" : "0"}`
    const now = Date.now()
    const cached = this.listDirectoryCache.get(cacheKey)
    if (cached && cached.expiresAt > now) {
      return cached.entries
    }

    const inFlight = this.listDirectoryInFlight.get(cacheKey)
    if (inFlight) {
      return inFlight
    }

    const task = (async () => {
      const desktopFiles = getDesktopFilesApi()
      try {
        if (desktopFiles) {
          const result = await desktopFiles.listDirectory(directoryPath || "", options)
          if (!result || !Array.isArray(result.entries)) {
            throw new FilesystemError("Directory listing returned an invalid response", {
              reason: "invalid-response",
            })
          }
          const entries = result.entries.map<FilesystemEntry>((entry) => ({
            name: entry.name,
            path: normalizeFsPath(entry.path),
            isDirectory: !!entry.isDirectory,
            isFile: !entry.isDirectory,
            isSymbolicLink: false,
          }))
          this.listDirectoryCache.set(cacheKey, {
            entries,
            expiresAt: Date.now() + FS_LIST_CACHE_TTL_MS,
          })
          return entries
        }

        const params = new URLSearchParams()
        if (directoryPath && directoryPath.trim().length > 0) {
          params.set("path", directoryPath)
        }
        if (options?.respectGitignore) {
          params.set("respectGitignore", "true")
        }
        const query = params.toString()
        const response = await runtimeFetch(`${this.baseUrl}/fs/list${query ? `?${query}` : ""}`)
        if (!response.ok) {
          const error = await response.json().catch(() => ({}))
          const message = typeof error.error === "string" ? error.error : "Failed to list directory"
          throw new FilesystemError(message, {
            reason: parseFilesystemErrorReason((error as { reason?: unknown }).reason),
            status: response.status,
          })
        }

        const result = await response.json()
        if (!result || !Array.isArray(result.entries)) {
          throw new FilesystemError("Directory listing returned an invalid response", {
            reason: "invalid-response",
          })
        }

        const entries = result.entries as FilesystemEntry[]
        this.listDirectoryCache.set(cacheKey, {
          entries,
          expiresAt: Date.now() + FS_LIST_CACHE_TTL_MS,
        })
        return entries
      } catch (error) {
        console.error("Failed to list directory contents:", error)
        throw error
      }
    })()

    const trackedTask = task.finally(() => {
      if (this.listDirectoryInFlight.get(cacheKey) === trackedTask) {
        this.listDirectoryInFlight.delete(cacheKey)
      }
    })
    this.listDirectoryInFlight.set(cacheKey, trackedTask)
    return trackedTask
  }

  async searchFiles(
    query: string,
    options?: {
      directory?: string | null
      limit?: number
      type?: "file" | "directory"
    },
  ): Promise<ProjectFileSearchHit[]> {
    const directory = this.resolveDirectory(options?.directory)
    const normalizedDirectory = directory ? normalizeFsPath(directory) : null

    try {
      const response = await call("file.find", () =>
        this.clientFor(directory).file.find({
          query,
          limit: options?.limit !== undefined && Number.isFinite(options.limit) ? options.limit : undefined,
          type: options?.type,
        }),
      )

      return response.data.map<ProjectFileSearchHit>((item) => {
        const normalizedRelativePath = normalizeFsPath(item.path)
        const name = normalizedRelativePath.split("/").filter(Boolean).pop() || normalizedRelativePath
        const normalizedPath = normalizedDirectory
          ? normalizeFsPath(`${normalizedDirectory}/${normalizedRelativePath}`)
          : normalizeFsPath(normalizedRelativePath)

        return {
          name,
          path: normalizedPath,
          relativePath: normalizedRelativePath,
          extension: name.includes(".") ? name.split(".").pop()?.toLowerCase() : undefined,
        }
      })
    } catch (error) {
      console.error("Failed to search files:", error)
      throw error
    }
  }

  async getFilesystemHome(): Promise<string | null> {
    const runtimeKey = getRuntimeKey()
    if (!runtimeKey || runtimeKey === "local") {
      const desktopHome = await getDesktopHomeDirectory()
      if (desktopHome) {
        return desktopHome
      }
    }

    try {
      const response = await runtimeFetch(FS_HOME_ROUTE, {
        method: "GET",
        headers: {
          Accept: "application/json",
        },
      })

      if (!response.ok) {
        const error = await response.json().catch(() => ({}))
        const message =
          typeof error.error === "string" && error.error.length > 0 ? error.error : "Failed to resolve home directory"
        throw new Error(message)
      }

      const payload = await response.json()
      if (payload && typeof payload.home === "string" && payload.home.length > 0) {
        return payload.home
      }
      return null
    } catch (error) {
      console.warn("Failed to resolve filesystem home directory:", error)
      return null
    }
  }

  async getFilesystemHomeInfo(): Promise<z.infer<typeof fsHomeResponseSchema>> {
    const response = await runtimeFetch(FS_HOME_ROUTE, {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
    })
    if (!response.ok) {
      throw new Error(`Failed to resolve the chats root (${response.status})`)
    }
    return fsHomeResponseSchema.parse(await response.json())
  }

  async setOpenCodeWorkingDirectory(directoryPath: string | null | undefined): Promise<DirectorySwitchResult | null> {
    if (!directoryPath || typeof directoryPath !== "string" || !directoryPath.trim()) {
      console.warn("[OpencodeClient] setOpenCodeWorkingDirectory: invalid path", directoryPath)
      return null
    }

    const url = '/api/openchamber/directory'

    try {
      const response = await runtimeFetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ path: directoryPath }),
      })

      const payload = await response.json().catch(() => null)

      if (!response.ok) {
        const error = payload ?? {}
        const message =
          typeof error.error === "string" && error.error.length > 0 ? error.error : "Failed to update OpenCode working directory"
        throw new Error(message)
      }

      if (payload && typeof payload === "object") {
        return payload as DirectorySwitchResult
      }

      return {
        success: true,
        restarted: false,
        path: directoryPath,
      }
    } catch (error) {
      console.warn("Failed to update OpenCode working directory:", error)
      throw error
    }
  }
}

export const opencodeClient = new OpencodeService()
