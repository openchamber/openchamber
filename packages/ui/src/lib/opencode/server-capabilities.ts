import { z } from "zod"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { nodeIdOfLocation } from "@/lib/locations/location"
import { waitAtMost } from "@/lib/timing/waitAtMost"

const PART_SHELLS_CAPABILITY = "api.message-part-shells.v1"
const COLD_MESSAGE_WINDOW_CAPABILITY = "api.cold-message-window.v1"
export const ROOTS_ONLY_CAPABILITY = "api.session-roots-only.v1"
export const ROOTS_ONLY_HEADER = "x-openchamber-roots-only"

const CHECK_WAIT_MS = 5_000
const serverCapabilitiesSchema = z.object({ compatibility: z.object({ capabilities: z.array(z.string()) }) })

export type ServerCapability = typeof PART_SHELLS_CAPABILITY | typeof ROOTS_ONLY_CAPABILITY | typeof COLD_MESSAGE_WINDOW_CAPABILITY

export class ServerCapabilities {
  private known = new Map<string, Set<string>>()
  private denied = new Map<string, Set<string>>()
  private checks = new Map<string, Promise<void>>()

  has(capability: ServerCapability, runtimeKey = getRuntimeKey()): boolean | undefined {
    if (this.denied.get(runtimeKey)?.has(capability)) return false
    return this.known.get(runtimeKey)?.has(capability)
  }

  learn(): void {
    const runtimeKey = getRuntimeKey()
    if (!this.known.has(runtimeKey)) void this.check(runtimeKey)
  }

  async messageShellsVersion(version: string, coldWindow?: boolean, directory?: string | null): Promise<string | undefined> {
    const node = nodeIdOfLocation(directory)
    const key = this.locationKey(directory)
    if (node && this.has(PART_SHELLS_CAPABILITY, key) === undefined) {
      void this.check(key, node)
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

  private locationKey(directory?: string | null): string {
    const node = nodeIdOfLocation(directory)
    return node ? `${getRuntimeKey()}\nnode:${node}` : getRuntimeKey()
  }

  async supports(capability: ServerCapability, directory?: string | null): Promise<boolean> {
    const runtimeKey = this.locationKey(directory)
    const known = this.has(capability, runtimeKey)
    if (known !== undefined) return known
    await this.check(runtimeKey, nodeIdOfLocation(directory))
    return this.has(capability, runtimeKey) ?? false
  }

  deny(capability: ServerCapability, directory?: string | null): void {
    const runtimeKey = this.locationKey(directory)
    const denied = this.denied.get(runtimeKey) ?? new Set<string>()
    denied.add(capability)
    this.denied.set(runtimeKey, denied)
  }

  private check(runtimeKey: string, node?: string | null): Promise<void> {
    const pending = this.checks.get(runtimeKey)
    if (pending) return pending
    let bounded: Promise<void> | null = null
    const read = runtimeFetch(node ? "/api/openchamber/node/version" : "/api/version", {
      headers: { Accept: "application/json" }, query: node ? { directory: `/nodes/${node}` } : undefined, cache: "no-store",
    })
      .then(async (response) => {
        const parsed = serverCapabilitiesSchema.safeParse(response.ok ? await response.json().catch(() => null) : null)
        if (response.ok || response.status === 404) this.known.set(runtimeKey, new Set(parsed.success ? parsed.data.compatibility.capabilities : []))
      })
      .catch(() => undefined)
      .finally(() => { if (this.checks.get(runtimeKey) === bounded) this.checks.delete(runtimeKey) })
    bounded = waitAtMost(CHECK_WAIT_MS, read)
    this.checks.set(runtimeKey, bounded)
    return bounded
  }
}
