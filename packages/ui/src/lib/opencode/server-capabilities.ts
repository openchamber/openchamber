import { z } from "zod"
import { runtimeFetch } from "@/lib/runtime-fetch"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { waitAtMost } from "@/lib/timing/waitAtMost"

export const PART_SHELLS_CAPABILITY = "api.message-part-shells.v1"
export const COLD_MESSAGE_WINDOW_CAPABILITY = "api.cold-message-window.v1"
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

  async messageShellsVersion(version: string, coldWindow?: boolean): Promise<string | undefined> {
    if (!await this.supports(PART_SHELLS_CAPABILITY)) return undefined
    if (coldWindow && await this.supports(COLD_MESSAGE_WINDOW_CAPABILITY)) return `${version},cold-window`
    return version
  }

  rejectMessageShells(): undefined {
    this.deny(PART_SHELLS_CAPABILITY)
    return undefined
  }

  async supports(capability: ServerCapability): Promise<boolean> {
    const runtimeKey = getRuntimeKey()
    const known = this.has(capability, runtimeKey)
    if (known !== undefined) return known
    await this.check(runtimeKey)
    return this.has(capability, runtimeKey) ?? false
  }

  deny(capability: ServerCapability): void {
    const runtimeKey = getRuntimeKey()
    const denied = this.denied.get(runtimeKey) ?? new Set<string>()
    denied.add(capability)
    this.denied.set(runtimeKey, denied)
  }

  private check(runtimeKey: string): Promise<void> {
    const pending = this.checks.get(runtimeKey)
    if (pending) return pending
    let bounded: Promise<void> | null = null
    const read = runtimeFetch("/api/version", { headers: { Accept: "application/json" }, cache: "no-store" })
      .then(async (response) => {
        const parsed = serverCapabilitiesSchema.safeParse(response.ok ? await response.json().catch(() => null) : null)
        this.known.set(runtimeKey, new Set(parsed.success ? parsed.data.compatibility.capabilities : []))
      })
      .catch(() => undefined)
      .finally(() => { if (this.checks.get(runtimeKey) === bounded) this.checks.delete(runtimeKey) })
    bounded = waitAtMost(CHECK_WAIT_MS, read)
    this.checks.set(runtimeKey, bounded)
    return bounded
  }
}
