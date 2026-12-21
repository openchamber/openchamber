import { isOpencodeNotFound, normalizeOpencodeError, opencodeClient } from "./client"

export async function isCompactionAdmitted(sessionID: string, inboxID: string, directory: string): Promise<boolean> {
  const matches = (entry: { id: string; type: string }) => entry.type === "compaction" && entry.id === inboxID
  const { session } = opencodeClient.getScopedSdkClient(directory)
  try {
    const pending = await session.inbox.list({ sessionID })
    return pending.some(matches) || matches(await session.message.get({ sessionID, messageID: inboxID }))
  } catch (error) {
    const failure = normalizeOpencodeError("session.compact.lookup", error)
    if (isOpencodeNotFound(failure)) return false
    throw failure
  }
}
