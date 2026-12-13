import type { ContextPartMetadata } from "@/lib/messages/contextParts"
import { ascendingId } from "@/lib/opencode/ids"
import type { AttachedFile } from "@/stores/types/sessionTypes"

export type SyntheticContextPart = {
  id?: string
  text: string
  attachments?: AttachedFile[]
  synthetic?: boolean
  metadata?: ContextPartMetadata
}

export const withContextIds = (parts: readonly SyntheticContextPart[]): Array<SyntheticContextPart & { id: string }> =>
  parts.map((part) => ({ ...part, id: part.id ?? ascendingId("msg") }))
