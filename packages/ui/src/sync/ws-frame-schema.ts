import { z } from "zod"

export const wsFrameSchema = z.object({
  type: z.enum(["ready", "event", "error", "backpressure", "upstream-unavailable"]),
  replayReset: z.boolean().optional(),
  replayed: z.boolean().optional(),
  cursor: z.string().optional(),
  payload: z.unknown().optional(),
  eventId: z.string().optional(),
  directory: z.string().optional(),
  message: z.string().optional(),
})
