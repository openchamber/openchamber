import { describe, expect, test } from "bun:test"
import type { Message, Part, PartType, ToolPart } from "@/lib/opencode/model"
import {
  getSessionMaterializationRequestKey,
  getSessionMaterializationStatus,
  getStaleRunningToolMessageID,
  isSessionMaterializationStillNeeded,
  materializeSessionSnapshots,
} from "../materialization"

function message(id: string, sessionID = "ses_1"): Message {
  return { id, sessionID, role: "assistant", time: { created: 1 }, agent: "agent", providerID: "provider", modelID: "model" }
}

function userMessage(id: string, sessionID = "ses_1"): Message {
  return { id, sessionID, role: "user", time: { created: 1 } }
}

function completedAssistantMessage(id: string, sessionID = "ses_1"): Message {
  return {
    id,
    sessionID,
    role: "assistant",
    time: { created: 1, completed: 4000 },
    modelID: "model",
    providerID: "provider",
    agent: "agent",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }
}

function part(id: string, messageID: string, type: PartType = "text", text = id): Part {
  if (type === "reasoning") return { id, messageID, sessionID: "ses_1", type, text, time: { start: 1 } }
  if (type === "file") return { id, messageID, sessionID: "ses_1", type, mime: "text/plain", url: text }
  if (type === "agent") return { id, messageID, sessionID: "ses_1", type, name: text }
  if (type === "tool") {
    return { id, messageID, sessionID: "ses_1", type, callID: `call-${id}`, tool: text, state: { status: "pending", input: {}, raw: "" } }
  }
  return { id, messageID, sessionID: "ses_1", type: "text", text }
}

describe("getSessionMaterializationRequestKey", () => {
  test("isolates the same directory and session identity across runtimes", () => {
    expect(getSessionMaterializationRequestKey("runtime-a", "/repo", "ses_1"))
      .not.toBe(getSessionMaterializationRequestKey("runtime-b", "/repo", "ses_1"))
  })
})

describe("materializeSessionSnapshots", () => {
  test("a delivered record replaces the pending one a missed delivery left, at its delivery time", () => {
    const pending: Message = { id: "msg_s", sessionID: "ses_1", role: "synthetic", time: { created: 1 }, text: "result", pending: true }
    const delivered: Message = { id: "msg_s", sessionID: "ses_1", role: "synthetic", time: { created: 3 }, text: "result" }
    const later = { ...message("msg_a"), time: { created: 2 } }

    const result = materializeSessionSnapshots(
      { message: { ses_1: [pending, later] }, part: {} },
      "ses_1",
      [{ info: delivered, parts: [] }],
    )

    expect(result.message.ses_1).toEqual([later, delivered])
  })

  test("finalizes an active tool under a completed assistant message", () => {
    const completedMessage = completedAssistantMessage("msg_1")
    const staleRunningTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      tool: "bash",
      state: { status: "running", input: { command: "ls" }, time: { start: 1000 } },
      callID: "call-prt_1",
    } satisfies ToolPart

    const result = materializeSessionSnapshots(
      { message: {}, part: {} },
      "ses_1",
      [{ info: completedMessage, parts: [staleRunningTool] }],
    )

    const reconciledPart = result.part.msg_1[0]
    if (!reconciledPart || reconciledPart.type !== "tool") throw new Error("Expected tool part")
    if (reconciledPart.state.status !== "error") throw new Error("Expected interrupted tool part")
    expect(reconciledPart.state.error).toBe("Interrupted")
    expect(reconciledPart.state.time).toEqual({ start: 1000, end: 4000 })
    expect(getStaleRunningToolMessageID(result, "ses_1")).toBe(undefined)
  })

  test("preserves a terminal tool already observed when a completed snapshot is stale", () => {
    const completedMessage = completedAssistantMessage("msg_1")
    const terminalTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      tool: "bash",
      state: {
        status: "completed",
        input: { command: "ls" },
        output: "done",
        metadata: {},
        time: { start: 1000, end: 2000 },
      },
      callID: "call-prt_1",
    } satisfies ToolPart
    const staleRunningTool = {
      ...terminalTool,
      state: { status: "running", input: {}, time: { start: 1000 } },
    } satisfies ToolPart
    const state = {
      message: { ses_1: [completedMessage] },
      part: { msg_1: [terminalTool] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: completedMessage, parts: [staleRunningTool] }],
    )

    expect(result.part).toBe(state.part)
    expect(result.part.msg_1[0]).toBe(terminalTool)
  })

  test("marks an empty successful page as materialized", () => {
    const result = materializeSessionSnapshots(
      { message: {}, part: {} },
      "ses_1",
      [],
    )

    expect(result.message.ses_1).toEqual([])
    expect(result.messagesChanged).toBe(true)
    expect(getSessionMaterializationStatus(result, "ses_1")).toEqual({
      hasMessages: true,
      renderable: true,
      missingPartMessageIDs: [],
    })
  })

  test("materializes messages and parts together", () => {
    const result = materializeSessionSnapshots(
      { message: {}, part: {} },
      "ses_1",
      [{ info: message("msg_1"), parts: [part("prt_1", "msg_1")] }],
    )

    expect(result.message.ses_1.map((item) => item.id)).toEqual(["msg_1"])
    expect(result.part.msg_1.map((item) => item.id)).toEqual(["prt_1"])
    expect(result.messagesChanged).toBe(true)
    expect(result.partsChanged).toBe(true)
  })

  test("preserves unchanged references", () => {
    const existingMessage = message("msg_1")
    const existingPart = part("prt_1", "msg_1")
    const state = { message: { ses_1: [existingMessage] }, part: { msg_1: [existingPart] } }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: existingMessage, parts: [existingPart] }],
    )

    expect(result.message).toBe(state.message)
    expect(result.part).toBe(state.part)
    expect(result.messagesChanged).toBe(false)
    expect(result.partsChanged).toBe(false)
  })

  test("skips non-rendered part types", () => {
    const result = materializeSessionSnapshots(
      { message: {}, part: {} },
      "ses_1",
      [{ info: message("msg_1"), parts: [part("prt_agent", "msg_1", "agent"), part("prt_text", "msg_1")] }],
      { skipPartTypes: new Set(["agent"]) },
    )

    expect(result.part.msg_1.map((item) => item.id)).toEqual(["prt_text"])
  })

  test("preserves newer live streaming text when a stale snapshot materializes", () => {
    const livePart = part("prt_1", "msg_1", "text", "First chunk ")
    const stalePart = part("prt_1", "msg_1", "text", "")
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [stalePart] }],
    )

    expect(result.part.msg_1[0]).toBe(livePart)
    expect((result.part.msg_1[0] as { text?: string })?.text).toBe("First chunk ")
  })

  test("preserves a finalized text or reasoning part when a snapshot of an open message omits time.end", () => {
    const sealedText: Part = {
      id: "msg_1:text:0",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "text",
      text: "Waiting for the test suite to finish.",
      time: { start: 1000, end: 1100 },
    }
    const sealedReasoning: Part = {
      id: "msg_1:reasoning:0",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "reasoning",
      text: "Checking the output",
      time: { start: 900, end: 950 },
    }
    const openTextSnapshot: Part = {
      id: "msg_1:text:0",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "text",
      text: "Waiting for the test suite to finish.",
      time: { start: 800 },
    }
    const staleReasoningSnapshot: Part = {
      id: "msg_1:reasoning:0",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "reasoning",
      text: "",
      time: { start: 900 },
    }
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [sealedReasoning, sealedText] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [staleReasoningSnapshot, openTextSnapshot] }],
    )

    expect(result.part).toBe(state.part)
    expect(result.part.msg_1[0]).toBe(sealedReasoning)
    expect(result.part.msg_1[1]).toBe(sealedText)

    const completedTextSnapshot: Part = {
      ...openTextSnapshot,
      time: { start: 800, end: 4000 },
    }
    const settled = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: completedAssistantMessage("msg_1"), parts: [sealedReasoning, completedTextSnapshot] }],
    )
    expect(settled.part.msg_1[1]).toEqual(completedTextSnapshot)
  })

  test("preserves live streaming parts omitted by a stale snapshot", () => {
    const livePart = part("prt_1", "msg_1", "text", "First chunk ")
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [] }],
    )

    expect(result.part.msg_1[0]).toBe(livePart)
  })

  test("preserves a locally aborted assistant message when a stale unfinished snapshot arrives", () => {
    const unfinishedMessage = message("msg_1")
    if (unfinishedMessage.role !== "assistant") throw new Error("Expected assistant fixture")
    const abortedMessage: Message = {
      ...unfinishedMessage,
      time: { created: 1, completed: 5000 },
      error: { type: "aborted", message: "aborted" },
      closedLocally: true,
    }
    const staleMessage = message("msg_1")
    const state = {
      message: { ses_1: [abortedMessage] },
      part: { msg_1: [] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: staleMessage, parts: [] }],
    )

    expect(result.message).toBe(state.message)
    expect(result.message.ses_1[0]).toBe(abortedMessage)
    expect(result.message.ses_1[0]).not.toBe(staleMessage)
  })

  test("a compaction that ended while away takes the fetched record over the running one", () => {
    const running: Message = { id: "msg_c", sessionID: "ses_1", role: "compaction", time: { created: 2 }, status: "running", reason: "manual", summary: "" }
    const ended: Message = { ...running, status: "completed", summary: "## Objective", model: { providerID: "fake", id: "compactor" } }

    const result = materializeSessionSnapshots(
      { message: { ses_1: [completedAssistantMessage("msg_a"), running] }, part: {} },
      "ses_1",
      [{ info: completedAssistantMessage("msg_a"), parts: [] }, { info: ended, parts: [] }],
    )

    expect(result.message.ses_1[1]).toBe(ended)
  })

  const settledCompaction = (id: string, created: number, summary: string, input = 1200): Message => ({
    id, sessionID: "ses_1", role: "compaction", time: { created }, status: "completed", reason: "manual", summary,
    model: { providerID: "fake", id: "compactor" },
    cost: input / 1000,
    tokens: { input, output: 80, reasoning: 0, cache: { read: 0, write: 0 } },
  })

  for (const summary of ["## Objective", ""]) {
    test(`a compaction settled by its ended event alone takes the page's record id without a second card (summary ${JSON.stringify(summary)})`, () => {
      const live = settledCompaction("msg_evt_9", 9, summary)
      const stored = settledCompaction("msg_c", 2, summary)

      const result = materializeSessionSnapshots(
        { message: { ses_1: [completedAssistantMessage("msg_a"), live] }, part: {} },
        "ses_1",
        [{ info: completedAssistantMessage("msg_a"), parts: [] }, { info: stored, parts: [] }],
      )

      expect(result.message.ses_1.map((message) => message.id)).toEqual(["msg_a", "msg_c"])
      expect(result.message.ses_1[1]).toBe(stored)
    })
  }

  test("an older page keeps a newer compaction that shares its summary", () => {
    const newer = settledCompaction("msg_c2", 9, "## Objective", 3400)
    const older = settledCompaction("msg_c1", 2, "## Objective", 1200)

    const result = materializeSessionSnapshots(
      { message: { ses_1: [completedAssistantMessage("msg_a"), newer] }, part: {} },
      "ses_1",
      [{ info: older, parts: [] }],
      { mode: "prepend" },
    )

    expect(result.message.ses_1.map((message) => message.id)).toEqual(["msg_c1", "msg_a", "msg_c2"])
  })

  const failedCompaction = (id: string, created: number): Message => ({
    id, sessionID: "ses_1", role: "compaction", time: { created }, status: "failed", reason: "auto", summary: "",
    error: { type: "aborted", message: "Compaction was aborted" },
  })
  const promptAt = (id: string, created: number): Message => ({ id, sessionID: "ses_1", role: "user", time: { created } })

  test("a compaction settled by its failed event alone takes the page's record id without a second card", () => {
    const earlier = failedCompaction("msg_c1", 2)
    const live = failedCompaction("msg_evt_9", 9)
    const stored = failedCompaction("msg_c2", 8)
    const page = [earlier, promptAt("msg_u", 5), stored]

    const result = materializeSessionSnapshots(
      { message: { ses_1: [earlier, promptAt("msg_u", 5), live] }, part: {} },
      "ses_1",
      page.map((info) => ({ info, parts: [] })),
    )

    expect(result.message.ses_1).toEqual(page)
  })

  test("an older page keeps a newer failed compaction that failed the same way", () => {
    const newer = failedCompaction("msg_evt_9", 9)
    const older = failedCompaction("msg_c1", 2)

    const result = materializeSessionSnapshots(
      { message: { ses_1: [promptAt("msg_u", 5), newer] }, part: {} },
      "ses_1",
      [{ info: older, parts: [] }],
      { mode: "prepend" },
    )

    expect(result.message.ses_1.map((message) => message.id)).toEqual(["msg_c1", "msg_u", "msg_evt_9"])
  })

  test("an older page holding only the previous attempt keeps the failed attempt that ran right after it", () => {
    const newer = failedCompaction("msg_c2", 9)
    const older = failedCompaction("msg_c1", 2)

    const result = materializeSessionSnapshots(
      { message: { ses_1: [newer, promptAt("msg_u", 12)] }, part: {} },
      "ses_1",
      [{ info: older, parts: [] }],
      { mode: "prepend" },
    )

    expect(result.message.ses_1.map((message) => message.id)).toEqual(["msg_c1", "msg_c2", "msg_u"])
  })

  test("replaces a locally aborted assistant message with the authoritative completed snapshot", () => {
    const unfinishedMessage = message("msg_1")
    if (unfinishedMessage.role !== "assistant") throw new Error("Expected assistant fixture")
    const abortedMessage: Message = {
      ...unfinishedMessage,
      time: { created: 1, completed: 5000 },
      error: { type: "aborted", message: "aborted" },
      closedLocally: true,
    }
    const completedMessage: Message = {
      ...unfinishedMessage,
      time: { created: 1, completed: 4000 },
    }
    const state = {
      message: { ses_1: [abortedMessage] },
      part: { msg_1: [] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: completedMessage, parts: [] }],
    )

    const reconciled = result.message.ses_1[0]
    expect(reconciled).toBe(completedMessage)
    expect(reconciled?.role).toBe("assistant")
    if (reconciled?.role !== "assistant") throw new Error("Expected assistant result")
    expect("error" in reconciled).toBe(false)
    expect(reconciled.time.completed).toBe(4000)
  })

  test("does not preserve omitted optimistic user text parts beside server snapshot parts", () => {
    const optimisticPart = { id: "prt_optimistic", messageID: "msg_1", type: "text", text: "Hello" } as Part
    const serverPart = part("prt_server", "msg_1", "text", "Hello")
    const state = {
      message: { ses_1: [userMessage("msg_1")] },
      part: { msg_1: [optimisticPart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: userMessage("msg_1"), parts: [serverPart] }],
    )

    expect(result.part.msg_1).toEqual([serverPart])
  })

  test("clears pending on a steered user message when durable history supersedes a missed delivery", () => {
    const pendingUser: Message = { id: "msg_steer", sessionID: "ses_1", role: "user", time: { created: 5 }, pending: true }
    const durableUser: Message = { id: "msg_steer", sessionID: "ses_1", role: "user", time: { created: 20 } }
    const reply = completedAssistantMessage("msg_a")
    const state = {
      message: { ses_1: [pendingUser, reply] },
      part: {},
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: reply, parts: [] }, { info: durableUser, parts: [] }],
    )

    expect(result.message.ses_1).toEqual([reply, durableUser])
    expect("pending" in result.message.ses_1[1]).toBe(false)
  })

  test("keeps pending when an incoming un-echoed optimistic user record is still pending", () => {
    const pendingUser: Message = { id: "msg_steer", sessionID: "ses_1", role: "user", time: { created: 5 }, pending: true }
    const incomingPending: Message = { id: "msg_steer", sessionID: "ses_1", role: "user", time: { created: 5 }, pending: true }
    const state = {
      message: { ses_1: [pendingUser] },
      part: {},
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: incomingPending, parts: [] }],
    )

    expect(result.message.ses_1[0]).toMatchObject({ id: "msg_steer", pending: true })
  })

  test("preserves state.time from existing part when snapshot drops it", () => {
    const livePart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "completed", time: { start: 1000, end: 2000 } },
    } as unknown as Part
    const snapshotPart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "completed" },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [snapshotPart] }],
    )

    const mergedPart = result.part.msg_1[0] as { state?: { time?: { start?: number; end?: number } } }
    expect(mergedPart.state?.time?.start).toBe(1000)
    expect(mergedPart.state?.time?.end).toBe(2000)
  })

  test("does not regress a locally interrupted tool (error + end) when a stale running snapshot arrives", () => {
    // The #2577 mark writes status "error" + end time; a later stale refresh
    // that still reports the part as running must not undo it.
    const interruptedTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "error", error: "Interrupted", time: { start: 1000, end: 5000 } },
    } as unknown as Part
    const staleRunningTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "running", time: { start: 1000 } },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [interruptedTool] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [staleRunningTool] }],
    )

    expect(result.part.msg_1[0]).toBe(interruptedTool)
    expect(result.part.msg_1[0]).not.toBe(staleRunningTool)
    expect((result.part.msg_1[0] as { state: { status: string } }).state.status).toBe("error")
  })

  test("keeps a live running subagent call when a stale pending snapshot arrives", () => {
    const runningTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      callID: "call-1",
      tool: "subagent",
      state: { status: "running", input: {}, metadata: { sessionID: "ses_child" }, time: { start: 1000 } },
    } satisfies ToolPart
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [runningTool] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [{ ...runningTool, state: { status: "pending", input: {}, raw: "" } }] }],
    )

    expect(result.part.msg_1[0]).toBe(runningTool)
  })

  test("keeps live progress metadata when a stale running snapshot lacks it", () => {
    const runningTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      callID: "call-1",
      tool: "subagent",
      state: { status: "running", input: {}, metadata: { sessionID: "ses_child" }, time: { start: 1000 } },
    } satisfies ToolPart
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [runningTool] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [{ ...runningTool, state: { status: "running", input: {}, time: { start: 1000 } } }] }],
    )

    const merged = result.part.msg_1[0]
    if (merged?.type !== "tool" || merged.state.status !== "running") throw new Error("Expected running tool part")
    expect(merged.state.metadata).toEqual({ sessionID: "ses_child" })
  })

  test("does not regress a completed tool when a stale running snapshot arrives", () => {
    const completedTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "completed", output: "done", time: { start: 1000, end: 2000 } },
    } as unknown as Part
    const staleRunningTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "running", time: { start: 1000 } },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [completedTool] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [staleRunningTool] }],
    )

    expect(result.part).toBe(state.part)
    expect(result.part.msg_1[0]).toBe(completedTool)
    expect(getStaleRunningToolMessageID(result, "ses_1")).toBe(undefined)
  })

  test("keeps a whole finished call when a page brings its shell, and takes the whole call over a shell", () => {
    const whole = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      tool: "read",
      callID: "call-prt_1",
      state: { status: "completed", input: { path: "a.ts" }, output: "file body", metadata: {}, time: { start: 1, end: 2 } },
    } satisfies ToolPart
    const shell = {
      ...whole,
      state: { ...whole.state, output: "", metadata: { openchamberContentShell: { chars: 9 } } },
    } satisfies ToolPart
    const info = completedAssistantMessage("msg_1")

    const holdingWhole = materializeSessionSnapshots({ message: { ses_1: [info] }, part: { msg_1: [whole] } }, "ses_1", [{ info, parts: [shell] }])
    expect(holdingWhole.part.msg_1[0]).toBe(whole)

    const holdingShell = materializeSessionSnapshots({ message: { ses_1: [info] }, part: { msg_1: [shell] } }, "ses_1", [{ info, parts: [whole] }])
    expect(holdingShell.part.msg_1[0]).toEqual(whole)
  })

  test("preserves state.attachments from existing part when completed snapshot lacks them", () => {
    const livePart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: {
        status: "completed",
        output: "done",
        time: { start: 100, end: 200 },
        attachments: [{ id: "att-1", type: "file", mime: "image/png", url: "data:image/png,..." }],
      },
    } as unknown as Part
    const snapshotPart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "completed", output: "done", time: { start: 100, end: 200 } },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [snapshotPart] }],
    )

    const mergedPart = result.part.msg_1[0] as { state?: { attachments?: Array<unknown> } }
    expect(mergedPart.state?.attachments).toHaveLength(1)
    expect((mergedPart.state?.attachments?.[0] as { id?: string })?.id).toBe("att-1")
  })

  test("preserves state.attachments during streaming merge when snapshot has no end time", () => {
    const livePart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: {
        status: "running",
        time: { start: 100 },
        attachments: [{ id: "att-1", type: "file", mime: "image/png", url: "data:image/png,..." }],
      },
    } as unknown as Part
    const snapshotPart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "running", time: { start: 100 } },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [snapshotPart] }],
    )

    const mergedPart = result.part.msg_1[0] as { state?: { attachments?: Array<unknown> } }
    expect(mergedPart.state?.attachments).toHaveLength(1)
    expect((mergedPart.state?.attachments?.[0] as { id?: string })?.id).toBe("att-1")
  })

  test("preserves both state.attachments and state.time.start during streaming merge when snapshot lacks both", () => {
    const livePart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: {
        status: "running",
        time: { start: 100 },
        attachments: [{ id: "att-1", type: "file", mime: "image/png", url: "data:image/png,..." }],
      },
    } as unknown as Part
    const snapshotPart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "running" },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [snapshotPart] }],
    )

    const mergedPart = result.part.msg_1[0] as { state?: { attachments?: Array<unknown>; time?: { start?: number; end?: number } } }
    expect(mergedPart.state?.attachments).toHaveLength(1)
    expect((mergedPart.state?.attachments?.[0] as { id?: string })?.id).toBe("att-1")
    expect(mergedPart.state?.time?.start).toBe(100)
  })

  test("does not merge existing state.attachments when snapshot has its own", () => {
    const livePart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: {
        status: "completed",
        output: "done",
        time: { start: 100, end: 200 },
        attachments: [{ id: "att-old", type: "file", mime: "image/png", url: "data:image/png,..." }],
      },
    } as unknown as Part
    const snapshotPart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: {
        status: "completed",
        output: "done",
        time: { start: 100, end: 200 },
        attachments: [{ id: "att-new", type: "file", mime: "image/jpeg", url: "data:image/jpeg,..." }],
      },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [snapshotPart] }],
    )

    const mergedPart = result.part.msg_1[0] as { state?: { attachments?: Array<unknown> } }
    expect(mergedPart.state?.attachments).toHaveLength(1)
    expect((mergedPart.state?.attachments?.[0] as { id?: string })?.id).toBe("att-new")
  })

  test("treats empty state.attachments in completed snapshot as authoritative", () => {
    const livePart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: {
        status: "completed",
        output: "done",
        time: { start: 100, end: 200 },
        attachments: [{ id: "att-old", type: "file", mime: "image/png", url: "data:image/png,..." }],
      },
    } as unknown as Part
    const snapshotPart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: {
        status: "completed",
        output: "done",
        time: { start: 100, end: 200 },
        attachments: [],
      },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [snapshotPart] }],
    )

    const mergedPart = result.part.msg_1[0] as { state?: { attachments?: Array<unknown> } }
    expect(mergedPart.state?.attachments).toEqual([])
  })

  test("treats empty state.attachments in streaming snapshot as authoritative", () => {
    const livePart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: {
        status: "running",
        time: { start: 100 },
        attachments: [{ id: "att-old", type: "file", mime: "image/png", url: "data:image/png,..." }],
      },
    } as unknown as Part
    const snapshotPart = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      state: { status: "running", time: { start: 100 }, attachments: [] },
    } as unknown as Part
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: { msg_1: [livePart] },
    }

    const result = materializeSessionSnapshots(
      state,
      "ses_1",
      [{ info: message("msg_1"), parts: [snapshotPart] }],
    )

    const mergedPart = result.part.msg_1[0] as { state?: { attachments?: Array<unknown> } }
    expect(mergedPart.state?.attachments).toEqual([])
  })
})

describe("getSessionMaterializationStatus", () => {
  test("complete parts do not establish known-missing history coverage", () => {
    const state = {
      message: { ses_1: [userMessage("msg_u"), completedAssistantMessage("msg_done")] },
      part: { msg_done: [part("prt_1", "msg_done")] },
    }

    expect(getSessionMaterializationStatus(state, "ses_1", { historyCovered: false })).toEqual({
      hasMessages: true,
      renderable: false,
      missingPartMessageIDs: [],
    })
    expect(getSessionMaterializationStatus(state, "ses_1", { historyCovered: true }).renderable).toBe(true)
    expect(getSessionMaterializationStatus(state, "ses_1").renderable).toBe(true)
  })

  test("requires assistant parts for renderable cached state", () => {
    const state = {
      message: { ses_1: [message("msg_1")] },
      part: {},
    }

    expect(getSessionMaterializationStatus(state, "ses_1")).toEqual({
      hasMessages: true,
      renderable: false,
      missingPartMessageIDs: ["msg_1"],
    })
  })

  test("treats user-only cached state as renderable", () => {
    const state = {
      message: { ses_1: [{ ...message("msg_1"), role: "user" } as Message] },
      part: {},
    }

    expect(getSessionMaterializationStatus(state, "ses_1")).toEqual({
      hasMessages: true,
      renderable: true,
      missingPartMessageIDs: [],
    })
  })

  // OpenCode 2.x opens each step of a turn as a new assistant message and sends
  // its parts seconds later. Counting that wait as a gap reloaded the whole
  // transcript page once per step.
  test("a running step without parts is renderable only in a transcript the loader holds", () => {
    const state = {
      message: { ses_1: [userMessage("msg_u"), completedAssistantMessage("msg_done"), message("msg_live")] },
      part: { msg_done: [part("prt_1", "msg_done")] },
    }

    expect(getSessionMaterializationStatus(state, "ses_1", { historyCovered: true })).toEqual({
      hasMessages: true,
      renderable: true,
      missingPartMessageIDs: [],
    })
    // Records only events delivered still need the session's history.
    expect(getSessionMaterializationStatus(state, "ses_1").renderable).toBe(false)
  })

  test("a finished step without parts stays a gap even in a held transcript", () => {
    const state = {
      message: { ses_1: [completedAssistantMessage("msg_done")] },
      part: {},
    }

    expect(getSessionMaterializationStatus(state, "ses_1", { historyCovered: true })).toEqual({
      hasMessages: true,
      renderable: false,
      missingPartMessageIDs: ["msg_done"],
    })
  })
})

describe("isSessionMaterializationStillNeeded", () => {
  test("skips empty-assistant recovery after a part bucket arrives", () => {
    const state = { message: { ses_1: [message("msg_1")] }, part: { msg_1: [part("prt_1", "msg_1")] } }

    expect(isSessionMaterializationStillNeeded(state, "ses_1", {
      reason: "empty-assistant-message",
      messageID: "msg_1",
    })).toBe(false)
  })

  test("treats an explicit empty part bucket as authoritative", () => {
    const state = { message: { ses_1: [message("msg_1")] }, part: { msg_1: [] } }

    expect(isSessionMaterializationStillNeeded(state, "ses_1", {
      reason: "empty-assistant-message",
      messageID: "msg_1",
    })).toBe(false)
  })

  test("skips missing-message and missing-part recovery after ordered events repair state", () => {
    const state = { message: { ses_1: [message("msg_1")] }, part: { msg_1: [part("prt_1", "msg_1")] } }

    expect(isSessionMaterializationStillNeeded(state, "ses_1", {
      reason: "missing-owning-message",
      messageID: "msg_1",
    })).toBe(false)
    expect(isSessionMaterializationStillNeeded(state, "ses_1", {
      reason: "missing-delta-part",
      messageID: "msg_1",
      partID: "prt_1",
    })).toBe(false)
  })

  test("keeps recovery active while the requested entity is still missing", () => {
    const state = { message: { ses_1: [message("msg_1")] }, part: {} }

    expect(isSessionMaterializationStillNeeded(state, "ses_1", {
      reason: "orphan-delta",
      messageID: "msg_1",
      partID: "prt_1",
    })).toBe(true)
  })

  test("recovers a settled session whose trailing assistant still has a running tool", () => {
    const runningTool = {
      id: "prt_1",
      messageID: "msg_1",
      sessionID: "ses_1",
      type: "tool",
      tool: "read",
      state: { status: "running" },
    } as Part
    const state = { message: { ses_1: [message("msg_1")] }, part: { msg_1: [runningTool] } }

    expect(getStaleRunningToolMessageID(state, "ses_1")).toBe("msg_1")
    expect(isSessionMaterializationStillNeeded(state, "ses_1", {
      reason: "settled-running-tool",
      messageID: "msg_1",
    })).toBe(true)

    const completedState = {
      ...state,
      part: { msg_1: [{ ...runningTool, state: { status: "completed" } } as Part] },
    }
    expect(getStaleRunningToolMessageID(completedState, "ses_1")).toBe(undefined)
    expect(isSessionMaterializationStillNeeded(completedState, "ses_1", {
      reason: "settled-running-tool",
      messageID: "msg_1",
    })).toBe(false)
  })

  test("does not recover an older running tool after a newer user turn", () => {
    const state = {
      message: { ses_1: [message("msg_1"), userMessage("msg_2")] },
      part: {
        msg_1: [{
          id: "prt_1",
          messageID: "msg_1",
          sessionID: "ses_1",
          type: "tool",
          tool: "read",
          state: { status: "running" },
        } as Part],
      },
    }

    expect(getStaleRunningToolMessageID(state, "ses_1")).toBe(undefined)
  })
})
