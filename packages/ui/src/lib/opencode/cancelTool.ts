import { z } from "zod"

import type { ToolInput } from "./model"

export const CANCEL_TOOL = "cancel"

export const CANCEL_TOOL_METADATA = {
  displayName: "Cancel Background Work",
  category: "ai",
  outputLanguage: "text",
  inputFields: [{ key: "ids", label: "IDs", type: "text" }],
} as const

const cancelInputSchema = z.object({ ids: z.array(z.string()).catch([]) }).catch({ ids: [] })

export const cancelToolIds = (input: ToolInput | undefined): string[] => cancelInputSchema.parse(input ?? {}).ids
