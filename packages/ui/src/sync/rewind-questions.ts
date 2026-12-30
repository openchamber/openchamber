import { messagesFrom } from "./message-ordering"
import { dismissRecoveredQuestionsForSession } from "./recoverable-questions"
import { dirStoreForSession, dismissOpenFormsForSession } from "./session-actions"

export async function dismissQuestionsOnRewind(sessionId: string): Promise<void> {
  try {
    const { store } = dirStoreForSession(sessionId)
    const state = store.getState()
    for (const session of state.session) {
      if (!session.revert) continue
      dismissRecoveredQuestionsForSession(
        session.id,
        new Set(messagesFrom(state.message[session.id] ?? [], session.revert.messageID).map((message) => message.id)),
      )
    }
    await dismissOpenFormsForSession(sessionId)
  } catch (error) {
    console.error("[rewind-questions] Failed to dismiss open questions on rewind:", error)
  }
}
