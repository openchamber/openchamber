
import { z } from "zod"
import type { JobInfo } from "@opencode/client"

import type { Message, Metadata } from "./model"

export type RunningMediaJob = {
  kind: "image" | "video"
  id: string
  sessionID: string
  path: string
  model?: string
  startedAt: number
}

const startMetadataSchema = z.object({
  jobID: z.string().regex(/^(image|video)_.+/),
  path: z.string().min(1),
  model: z.string().min(1).optional(),
})

export function readMediaJobStart(metadata: Metadata | undefined): Omit<RunningMediaJob, "sessionID" | "startedAt"> | undefined {
  const parsed = startMetadataSchema.safeParse(metadata ?? {})
  if (!parsed.success) return undefined
  const { jobID: id, path, model } = parsed.data
  const kind = id.startsWith("video_") ? "video" : "image"
  if (kind === "image" && !model) return undefined
  return { kind, id, path, model }
}

const endMetadataSchema = z.object({
  // external: https://github.com/anomalyco/opencode/blob/v2.4.1/packages/core/src/tool/plugin/image-generate.ts The image tool is generate_image since 2.4.0.
  source: z.enum(["experimental_image_generate", "image_generate", "generate_image", "generate_video"]),
  jobID: z.string().min(1),
})

export function readMediaJobEnd(message: Message): string | undefined {
  if (message.role !== "synthetic") return undefined
  const parsed = endMetadataSchema.safeParse(message.metadata ?? {})
  if (!parsed.success) return undefined
  const { jobID, source } = parsed.data
  return jobID.startsWith(source === "generate_video" ? "video_" : "image_") ? jobID : undefined
}

const mediaJobWireSchema = z.object({
  kind: z.enum(["image", "video"]),
  id: z.string().min(1),
  sessionID: z.string().min(1),
  status: z.enum(["running", "completed", "error", "cancelled"]),
  path: z.string().optional(),
  model: z.string().optional(),
  time: z.object({ started: z.number() }),
})

// external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/core/src A restarted server can retain running image jobs after generation stops; jobs expire after 30 minutes.
export const IMAGE_JOB_LIFETIME_MS = 31 * 60 * 1000
export const mediaJobLifetime = (kind: RunningMediaJob["kind"]) =>
  kind === "video" ? 121 * 60 * 1000 : IMAGE_JOB_LIFETIME_MS

export type MediaJobUpdate = { id: string; sessionID: string; job: RunningMediaJob | null }

export function runningMediaJobs(list: readonly JobInfo[]) {
  return list.flatMap(job => mediaJobUpdate(job)?.job ?? [])
}

export const mediaJobUpdate = (info: unknown, now = Date.now()): MediaJobUpdate | undefined => {
  const parsed = mediaJobWireSchema.safeParse(info)
  if (!parsed.success) return undefined
  const { kind, id, sessionID, status, path, model, time } = parsed.data
  if (!id.startsWith(`${kind}_`)) return undefined
  if (status !== "running") return { id, sessionID, job: null }
  if (!path || (kind === "image" && !model)) return undefined
  if (now - time.started >= mediaJobLifetime(kind)) return { id, sessionID, job: null }
  return { id, sessionID, job: { kind, id, sessionID, path, model, startedAt: time.started } }
}
