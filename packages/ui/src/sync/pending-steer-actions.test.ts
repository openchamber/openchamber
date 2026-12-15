import { describe, expect, test } from "bun:test"
import { OpencodeApiError } from "@/lib/opencode/client"
import { withdrawFromInbox } from "./pending-steer-actions"

type Step = "ok" | number

// The OpenCode inbox as the server answers it: cancel succeeds even for an item it already delivered.
const inbox = (cancel: Step, read: Step) => {
  const calls: string[] = []
  const answer = (operation: string, step: Step) => {
    if (step !== "ok") throw new OpencodeApiError(operation, "refused", { status: step })
  }
  return {
    calls,
    client: {
      cancelInboxItem: async (sessionId: string, inboxId: string) => {
        calls.push(`cancel ${sessionId}/${inboxId}`)
        answer("session.inbox.cancel", cancel)
      },
      getSessionMessage: async (sessionId: string, messageId: string) => {
        calls.push(`read ${sessionId}/${messageId}`)
        answer("session.message.get", read)
        return { info: { id: messageId, sessionID: sessionId, role: "user" as const, time: { created: 1 } }, parts: [] }
      },
    },
  }
}

describe("withdrawFromInbox", () => {
  test("a message gone after the cancel was withdrawn before the agent took it", async () => {
    const { client, calls } = inbox("ok", 404)
    expect(await withdrawFromInbox("ses_1", "msg_steer", "/repo", client)).toEqual({ outcome: "withdrawn" })
    expect(calls).toEqual(["cancel ses_1/msg_steer", "read ses_1/msg_steer"])
  })

  test("a message still readable after the cancel already reached the agent", async () => {
    const { client } = inbox("ok", "ok")
    expect(await withdrawFromInbox("ses_1", "msg_steer", "/repo", client)).toEqual({ outcome: "delivered" })
  })

  test("a refused cancel is a failure, never a withdrawal", async () => {
    const refused = inbox(500, 404)
    const cancel = await withdrawFromInbox("ses_1", "msg_steer", "/repo", refused.client)
    expect(cancel.outcome).toBe("failed")
    expect(refused.calls).toEqual(["cancel ses_1/msg_steer"])

    const missingSession = await withdrawFromInbox("ses_1", "msg_steer", "/repo", inbox(404, 404).client)
    expect(missingSession.outcome).toBe("failed")
  })

  test("an accepted cancel whose outcome cannot be read is unknown, after one more read", async () => {
    const unreadable = inbox("ok", 503)
    expect((await withdrawFromInbox("ses_1", "msg_steer", "/repo", unreadable.client)).outcome).toBe("unknown")
    expect(unreadable.calls).toEqual(["cancel ses_1/msg_steer", "read ses_1/msg_steer", "read ses_1/msg_steer"])
  })
})
