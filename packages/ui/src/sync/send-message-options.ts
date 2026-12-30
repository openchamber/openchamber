import type { SkillMentions } from "@/lib/opencode/client"
import type { Metadata } from "@/lib/opencode/model"
import type { QueuedMessageGoal } from "@/stores/messageQueueStore"
import type { InputHistorySubmission } from "@/stores/useInputHistoryStore"
import type { NewSessionDraftState } from "./session-ui-store"

export type SentMessage = { route: 'command' | 'prompt' | 'shell'; sessionId: string; createdDirectory?: string }

type CapturedSendTarget = {
  runtimeKey: string
  sessionId: string
  directory: string
}

export type SendProgress = {
  sessionMinted?: (sessionId: string, chatDirectory: string | null) => void
  messageMinted?: (messageId: string) => void
  requestLeaving?: () => void | Promise<void>
}

export type MessageIds = { message: string; context: (index: number) => string; skillInstruction: (names: readonly string[]) => string }

export type SlashRoute = { kind: 'command'; name: string } | { kind: 'skill'; name: string } | { kind: 'prompt' }

export type SendMessageOptions = {
  userInitiated?: boolean
  target?: CapturedSendTarget
  isCurrentRuntime?: () => boolean
  sessionId?: string
  directory?: string
  historySubmissions?: InputHistorySubmission[]
  draftSnapshot?: NewSessionDraftState
  isCurrentDraft?: () => boolean
  onDraftAccepted?: (id: string, directory: string) => void
  delivery?: 'steer'
  skills?: SkillMentions
  metadata?: Metadata
  onSent?: (sent: SentMessage) => void
  queuedGoal?: QueuedMessageGoal | null
  recordEffort?: boolean
  effortRevision?: number
  progress?: SendProgress
  keepSessionModel?: boolean
  shownModelFallback?: boolean
  keepSessionAgent?: boolean
  messageIds?: MessageIds
  slashRoute?: SlashRoute
}
