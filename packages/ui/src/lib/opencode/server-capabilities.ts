import { z } from "zod"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { nodeIdOfLocation, spaceIdOfLocation } from "@/lib/locations/location"
import { afterDelay } from "@/lib/timing/afterDelay"
import { waitAtMost } from "@/lib/timing/waitAtMost"

const PART_SHELLS_CAPABILITY = "api.message-part-shells.v1"
const COLD_MESSAGE_WINDOW_CAPABILITY = "api.cold-message-window.v1"
export const CONVERSATION_ONLY_REWIND_CAPABILITY = "api.session-revert-conversation-only.v1"
export const ROOTS_ONLY_CAPABILITY = "api.session-roots-only.v1"
export const ROOTS_ONLY_HEADER = "x-openchamber-roots-only"

const CHECK_WAIT_MS = 5_000
const CHECK_ABORT_MS = 15_000
const RETRY_BASE_MS = 1_000
const RETRY_MAX_MS = 15_000
const MAX_RETRIES = 6

const serverCapabilitiesSchema = z.object({
  compatibility: z.object({
    capabilities: z.array(z.string()),
    pendingCapabilities: z.array(z.string()).optional(),
  }),
})

type CapabilityTarget =
  | { kind: "host" }
  | { kind: "node"; id: string }
  | { kind: "space"; id: string }

type CapabilityRequest = { path: string; query?: { directory: string } }
type ActiveCheck = { promise: Promise<void>; abort: () => void }
type RetryEntry = { attempt: number; cancel: (() => void) | null }

export type ServerCapability = typeof PART_SHELLS_CAPABILITY | typeof ROOTS_ONLY_CAPABILITY | typeof COLD_MESSAGE_WINDOW_CAPABILITY | typeof CONVERSATION_ONLY_REWIND_CAPABILITY

const abortableFetch = (
  path: string,
  init: Parameters<typeof runtimeFetch>[1],
  signal: AbortSignal,
): Promise<Response> => new Promise<Response>((resolve, reject) => {
  if (signal.aborted) { reject(new DOMException("Aborted", "AbortError")); return }
  const onAbort = () => reject(new DOMException("Aborted", "AbortError"))
  signal.addEventListener("abort", onAbort, { once: true })
  runtimeFetch(path, { ...init, signal }).then(
    (response) => { signal.removeEventListener("abort", onAbort); resolve(response) },
    (error) => { signal.removeEventListener("abort", onAbort); reject(error) },
  )
})

type ParsedCapabilities = z.infer<typeof serverCapabilitiesSchema>["compatibility"]

const abortableCapabilities = (response: Response, signal: AbortSignal): Promise<ParsedCapabilities | null> => new Promise((resolve) => {
  if (signal.aborted) { resolve(null); return }
  const onAbort = () => resolve(null)
  signal.addEventListener("abort", onAbort, { once: true })
  response.json().then(
    (value) => {
      signal.removeEventListener("abort", onAbort)
      const parsed = serverCapabilitiesSchema.safeParse(value)
      resolve(parsed.success ? parsed.data.compatibility : null)
    },
    () => { signal.removeEventListener("abort", onAbort); resolve(null) },
  )
})

export class ServerCapabilities {
  private known = new Map<string, Set<string>>()
  private pending = new Map<string, Set<string>>()
  private authoritative = new Set<string>()
  private denied = new Map<string, Set<string>>()
  private checks = new Map<string, ActiveCheck>()
  private revisions = new Map<string, number>()
  private retries = new Map<string, RetryEntry>()
  private scopeListeners = new Map<string, Set<() => void>>()

  subscribe = (listener: () => void, directory?: string | null, runtimeKey = getRuntimeKey()): (() => void) => {
    const scopeKey = this.locationKey(directory, runtimeKey)
    const listeners = this.scopeListeners.get(scopeKey) ?? new Set<() => void>()
    listeners.add(listener)
    this.scopeListeners.set(scopeKey, listeners)
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        this.scopeListeners.delete(scopeKey)
        this.clearRetry(scopeKey)
      }
    }
  }

  has(capability: ServerCapability, runtimeKey = getRuntimeKey()): boolean | undefined {
    if (this.denied.get(runtimeKey)?.has(capability)) return false
    if (this.pending.get(runtimeKey)?.has(capability)) return undefined
    const known = this.known.get(runtimeKey)
    const predatesPendingCapabilities = known !== undefined && !this.authoritative.has(runtimeKey)
    if (predatesPendingCapabilities && capability === CONVERSATION_ONLY_REWIND_CAPABILITY) return true
    return known?.has(capability)
  }

  read(capability: ServerCapability, directory?: string | null): boolean | undefined {
    return this.has(capability, this.locationKey(directory))
  }

  revision(directory?: string | null): number {
    return this.revisions.get(this.locationKey(directory)) ?? 0
  }

  learn(directory?: string | null, capability?: ServerCapability): void {
    const runtimeKey = this.locationKey(directory)
    const needsCheck = capability
      ? this.has(capability, runtimeKey) === undefined
      : !this.known.has(runtimeKey) || (this.pending.get(runtimeKey)?.size ?? 0) > 0
    if (needsCheck) void this.check(runtimeKey, this.targetOf(directory))
  }

  invalidate(runtimeKey = getRuntimeKey()): void {
    const keys = new Set([runtimeKey])
    for (const source of [this.known, this.pending, this.denied, this.checks, this.revisions, this.retries, this.scopeListeners]) {
      for (const key of source.keys()) if (key === runtimeKey || key.startsWith(`${runtimeKey}\n`)) keys.add(key)
    }
    this.invalidateKeys(keys)
  }

  invalidateAll(): void {
    const keys = new Set([getRuntimeKey()])
    for (const source of [this.known, this.pending, this.denied, this.checks, this.revisions, this.retries, this.scopeListeners]) {
      for (const key of source.keys()) keys.add(key)
    }
    this.invalidateKeys(keys)
  }

  invalidateLocation(directory: string): void {
    this.invalidateKeys([this.locationKey(directory)])
  }

  async messageShellsVersion(version: string, coldWindow?: boolean, directory?: string | null): Promise<string | undefined> {
    const target = this.targetOf(directory)
    const key = this.locationKey(directory)
    if (target.kind !== "host" && this.has(PART_SHELLS_CAPABILITY, key) === undefined) {
      void this.check(key, target)
      return undefined
    }
    if (!await this.supports(PART_SHELLS_CAPABILITY, directory)) return undefined
    if (coldWindow && await this.supports(COLD_MESSAGE_WINDOW_CAPABILITY, directory)) return `${version},cold-window`
    return version
  }

  rejectMessageShells(directory?: string | null): undefined {
    this.deny(PART_SHELLS_CAPABILITY, directory)
    return undefined
  }

  private targetOf(directory?: string | null): CapabilityTarget {
    const node = nodeIdOfLocation(directory)
    if (node) return { kind: "node", id: node }
    const space = spaceIdOfLocation(directory)
    if (space) return { kind: "space", id: space }
    return { kind: "host" }
  }

  private locationKey(directory?: string | null, runtimeKey = getRuntimeKey()): string {
    const target = this.targetOf(directory)
    if (target.kind === "host") return runtimeKey
    return `${runtimeKey}\n${target.kind}:${target.id}`
  }

  async supports(capability: ServerCapability, directory?: string | null): Promise<boolean> {
    return (await this.resolve(capability, directory)) ?? false
  }

  async resolve(capability: ServerCapability, directory?: string | null): Promise<boolean | undefined> {
    const runtimeKey = this.locationKey(directory)
    const known = this.has(capability, runtimeKey)
    if (known !== undefined) return known
    await this.check(runtimeKey, this.targetOf(directory))
    return this.has(capability, runtimeKey)
  }

  deny(capability: ServerCapability, directory?: string | null): void {
    const runtimeKey = this.locationKey(directory)
    const denied = this.denied.get(runtimeKey) ?? new Set<string>()
    denied.add(capability)
    this.denied.set(runtimeKey, denied)
    this.publish(runtimeKey)
  }

  private requestPath(target: CapabilityTarget): CapabilityRequest {
    if (target.kind === "node") return { path: "/api/openchamber/node/version", query: { directory: `/nodes/${target.id}` } }
    if (target.kind === "space") return { path: `/api/spaces/${encodeURIComponent(target.id)}/version` }
    return { path: "/api/version" }
  }

  private check(runtimeKey: string, target: CapabilityTarget): Promise<void> {
    const pending = this.checks.get(runtimeKey)
    if (pending) return pending.promise
    const revision = this.revisions.get(runtimeKey) ?? 0
    const { path, query } = this.requestPath(target)
    const controller = new AbortController()
    const cancelAbort = afterDelay(CHECK_ABORT_MS, () => controller.abort())
    let active: ActiveCheck | null = null
    const read = abortableFetch(path, { headers: { Accept: "application/json" }, query, cache: "no-store" }, controller.signal)
      .then(async (response) => {
        if (!response.ok) void response.body?.cancel?.().catch(() => undefined)
        const compatibility = response.ok ? await abortableCapabilities(response, controller.signal) : null
        const currentCheck = this.checks.get(runtimeKey)
        if ((this.revisions.get(runtimeKey) ?? 0) !== revision || (currentCheck && currentCheck !== active)) return
        if (compatibility) {
          this.known.set(runtimeKey, new Set(compatibility.capabilities))
          const pendingCapabilities = compatibility.pendingCapabilities
          if (pendingCapabilities !== undefined) this.authoritative.add(runtimeKey)
          else this.authoritative.delete(runtimeKey)
          if (pendingCapabilities?.length) {
            this.pending.set(runtimeKey, new Set(pendingCapabilities))
            this.scheduleRetry(runtimeKey, target, revision)
          } else {
            this.pending.delete(runtimeKey)
            this.clearRetry(runtimeKey)
          }
          this.publish(runtimeKey)
          return
        }
        if (response.status === 404) {
          this.known.set(runtimeKey, new Set())
          this.pending.delete(runtimeKey)
          this.authoritative.add(runtimeKey)
          this.clearRetry(runtimeKey)
          this.publish(runtimeKey)
          return
        }
        this.scheduleRetry(runtimeKey, target, revision)
      })
      .catch(() => {
        const currentCheck = this.checks.get(runtimeKey)
        if ((this.revisions.get(runtimeKey) ?? 0) !== revision || (currentCheck && currentCheck !== active)) return
        this.scheduleRetry(runtimeKey, target, revision)
      })
      .finally(() => {
        cancelAbort()
        if (this.checks.get(runtimeKey) === active) this.checks.delete(runtimeKey)
      })
    active = { promise: waitAtMost(CHECK_WAIT_MS, read), abort: () => controller.abort() }
    this.checks.set(runtimeKey, active)
    return active.promise
  }

  private scheduleRetry(runtimeKey: string, target: CapabilityTarget, revision: number): void {
    if ((this.scopeListeners.get(runtimeKey)?.size ?? 0) === 0) return
    const existing = this.retries.get(runtimeKey)
    const attempt = existing?.attempt ?? 0
    if (attempt >= MAX_RETRIES) return
    existing?.cancel?.()
    const delay = Math.min(RETRY_BASE_MS * (2 ** attempt), RETRY_MAX_MS)
    const entry: RetryEntry = { attempt: attempt + 1, cancel: null }
    entry.cancel = afterDelay(delay, () => {
      if (this.retries.get(runtimeKey) === entry) entry.cancel = null
      if ((this.revisions.get(runtimeKey) ?? 0) !== revision || (this.scopeListeners.get(runtimeKey)?.size ?? 0) === 0) return
      void this.check(runtimeKey, target)
    })
    this.retries.set(runtimeKey, entry)
  }

  private clearRetry(runtimeKey: string): void {
    const existing = this.retries.get(runtimeKey)
    if (!existing) return
    existing.cancel?.()
    this.retries.delete(runtimeKey)
  }

  private publish(scopeKey: string): void {
    for (const listener of this.scopeListeners.get(scopeKey) ?? []) listener()
  }

  private invalidateKeys(keys: Iterable<string>): void {
    const invalidated = [...keys]
    for (const key of invalidated) {
      this.clearRetry(key)
      this.checks.get(key)?.abort()
      this.revisions.set(key, (this.revisions.get(key) ?? 0) + 1)
      this.known.delete(key)
      this.pending.delete(key)
      this.authoritative.delete(key)
      this.denied.delete(key)
      this.checks.delete(key)
    }
    for (const key of invalidated) this.publish(key)
  }
}

export const serverCapabilities = new ServerCapabilities()
