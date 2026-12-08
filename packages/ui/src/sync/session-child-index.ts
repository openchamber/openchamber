import { z } from "zod"
import { runtimeFetch } from "@/lib/runtime-fetch"
import type { ChildLink } from "./session-child-links"

const LINKED_KINDS = new Set(["workflow-agent", "operator-child"])

const linksSchema = z.object({
  children: z.record(z.string(), z.object({ parentID: z.string().min(1), directory: z.string().optional(), kind: z.string().nullish(), archived: z.boolean() })),
})

export const readChildLinks = async (): Promise<Map<string, ChildLink> | null> => {
  const response = await runtimeFetch("/api/openchamber/session-index/children", { headers: { Accept: "application/json" }, cache: "no-store" })
  if (!response.ok) return null
  const parsed = linksSchema.safeParse(await response.json())
  if (!parsed.success) return null
  return new Map(Object.entries(parsed.data.children).map(([childId, entry]) => [childId, {
    parentID: entry.parentID,
    directory: entry.directory,
    archived: entry.archived,
    linked: LINKED_KINDS.has(entry.kind ?? ""),
  }]))
}
