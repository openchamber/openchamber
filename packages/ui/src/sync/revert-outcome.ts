import { ConversationRevertRefused } from "@/lib/opencode/conversation-revert"
import type { Message, Session } from "@/lib/opencode/model"
import { findMessagePageItem } from "@/lib/opencode/messagePaging"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { revertToMessage } from "./session-actions"
import { dismissQuestionsOnRewind } from "./rewind-questions"
import { getKnownSessionDirectory } from "./known-session"

const hasNoSnapshot = (message: Message) => message.role === "assistant" && !message.snapshot?.start

export async function revertLeftFilesUnchanged(sessionId: string, staged: NonNullable<Session["revert"]>, directory?: string | null): Promise<boolean> {
  if (staged.files?.length) return false
  const found = await findMessagePageItem(sessionId, ({ info }) => info.id === staged.messageID || hasNoSnapshot(info), { order: "desc" }, directory)
  return found ? hasNoSnapshot(found.info) : !staged.snapshot
}

export async function revertAndReportFiles(sessionId: string, messageId: string, files?: boolean): Promise<{ filesUnchanged: boolean }> {
  const isCurrentRuntime = captureRuntimeInstance()
  let staged: NonNullable<Session["revert"]>
  try {
    staged = await revertToMessage(sessionId, messageId, { refresh: true, files })
  } catch (error) {
    console.warn("[revert] failed to revert session:", error)
    if (isCurrentRuntime()) {
      const { toast } = await import("sonner")
      const { useI18nStore, formatMessage } = await import("@/lib/i18n/store")
      const messages = {
        "staged-files": "chat.revert.toast.stagedFiles",
        unsupported: "chat.revert.toast.unsupported",
      } as const
      const key = error instanceof ConversationRevertRefused ? messages[error.reason] : "chat.revert.toast.failed"
      toast.error(formatMessage(useI18nStore.getState().dictionary, key))
    }
    throw error
  }
  if (isCurrentRuntime()) await dismissQuestionsOnRewind(sessionId)
  if (files === false) return { filesUnchanged: isCurrentRuntime() }
  let filesUnchanged = !staged.snapshot
  try {
    filesUnchanged = await revertLeftFilesUnchanged(sessionId, staged, getKnownSessionDirectory(sessionId))
  } catch (error) {
    console.warn("[revert] could not read the reverted turns' snapshots:", error)
  }
  if (!isCurrentRuntime()) return { filesUnchanged: false }
  if (filesUnchanged) {
    const { toast } = await import("sonner")
    const { useI18nStore, formatMessage } = await import("@/lib/i18n/store")
    toast.warning(formatMessage(useI18nStore.getState().dictionary, "chat.revert.toast.filesUnchanged"))
  }
  return { filesUnchanged }
}
