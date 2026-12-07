import { z } from "zod"

const upstreamId = z.string().regex(/^[0-9a-f]{12}$/)

const upstreamStreamSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("openchamber:space-stream"),
    properties: z.object({ spaceId: upstreamId, status: z.enum(["connected", "disconnected", "gap"]), wasReady: z.boolean() }),
  }),
  z.object({
    type: z.literal("openchamber:node-stream"),
    properties: z.object({ nodeId: upstreamId, state: z.enum(["connected", "disconnected", "list", "gap"]), wasReady: z.boolean().optional() }),
  }),
])

export type UpstreamStream =
  | { kind: "space"; spaceId: string; status: "connected" | "disconnected" | "gap"; wasReady: boolean }
  | { kind: "node"; nodeId: string; status: "connected" | "disconnected" | "list" | "gap"; wasReady?: boolean | undefined }

export const readUpstreamStream = (payload: unknown): UpstreamStream | null => {
  const parsed = upstreamStreamSchema.safeParse(payload)
  if (!parsed.success) return null
  if (parsed.data.type === "openchamber:space-stream") return { kind: "space", ...parsed.data.properties }
  return { kind: "node", nodeId: parsed.data.properties.nodeId, status: parsed.data.properties.state, wasReady: parsed.data.properties.wasReady }
}
