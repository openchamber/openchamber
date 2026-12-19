import { describe, expect, test } from "bun:test"

import type { AssistantMessage, Session, SyntheticMessage, ToolPart } from "./model"
import {
  findSubagentCancellation,
  isRunningSubagentRunMessage,
  readBackgroundSubagentChildID,
  readSubagentRun,
  runningSubagentRunMessage,
  projectSubagentHistory,
  subagentCancellationNote,
} from "./subagent-run"

const report = (overrides: Partial<SyntheticMessage> = {}): SyntheticMessage => ({
  id: "msg_report",
  sessionID: "ses_parent",
  role: "synthetic",
  time: { created: 20 },
  text: '<subagent sessionID="ses_child" state="completed" description="review changes">\n## Findings\n\nNone.\n</subagent>',
  description: "review changes",
  metadata: { source: "subagent", childID: "ses_child", agent: "general", state: "completed" },
  ...overrides,
})

describe("readSubagentRun", () => {
  test("reads the child, state and unwrapped result of a report", () => {
    expect(readSubagentRun(report())).toEqual({
      childSessionID: "ses_child",
      agent: "general",
      state: "completed",
      description: "review changes",
      output: "## Findings\n\nNone.",
      reportedAt: 20,
    })
  })

  test("ignores synthetic messages that are not subagent reports", () => {
    expect(readSubagentRun(report({ metadata: undefined }))).toBeUndefined()
    expect(readSubagentRun(report({ metadata: { source: "plugin", childID: "ses_child", state: "completed" } }))).toBeUndefined()
    expect(readSubagentRun(report({ metadata: { source: "subagent", state: "completed" } }))).toBeUndefined()
  })

  test("unwraps the background-result envelope OpenCode 2.4 sends", () => {
    const text = '<background-result kind="subagent" sessionID="ses_child" state="completed" description="review changes">\n## Findings\n\nNone.\n</background-result>'
    expect(readSubagentRun(report({ text }))?.output).toBe("## Findings\n\nNone.")
  })

  test("keeps text without the envelope as is", () => {
    expect(readSubagentRun(report({ text: "plain" }))?.output).toBe("plain")
  })
})

describe("runningSubagentRunMessage", () => {
  test("builds a running entry that reads back as a run and cannot be cut at", () => {
    const child: Session = {
      id: "ses_child",
      parentID: "ses_parent",
      projectID: "proj",
      directory: "/repo",
      title: "review changes",
      agent: "general",
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 10, updated: 10 },
    }
    const message = runningSubagentRunMessage("ses_parent", child)

    expect(readSubagentRun(message)).toMatchObject({ childSessionID: "ses_child", state: "running", description: "review changes" })
    expect(message.time.created).toBe(10)
    expect(isRunningSubagentRunMessage(message.id)).toBe(true)
    expect(isRunningSubagentRunMessage("msg_report")).toBe(false)
  })
})

describe("subagent calls that went to the background", () => {
  const call = (metadata: Record<string, string>, status: "completed" | "running" = "completed"): ToolPart => ({
    id: "prt_call",
    sessionID: "ses_parent",
    messageID: "msg_assistant",
    type: "tool",
    callID: "call_1",
    tool: "subagent",
    state: status === "completed"
      ? { status, input: { agent: "general" }, output: "working in the background", metadata, time: { start: 1, end: 2 } }
      : { status, input: { agent: "general" }, metadata, time: { start: 1 } },
  })
  const assistant: AssistantMessage = {
    id: "msg_assistant", sessionID: "ses_parent", role: "assistant", time: { created: 5 },
    agent: "build", providerID: "p", modelID: "m",
  }

  test("reads the child of a backgrounded call only", () => {
    expect(readBackgroundSubagentChildID(call({ status: "running", sessionID: "ses_child" }))).toBe("ses_child")
    expect(readBackgroundSubagentChildID(call({ status: "completed", sessionID: "ses_child" }))).toBeUndefined()
    expect(readBackgroundSubagentChildID(call({ sessionID: "ses_child" }, "running"))).toBeUndefined()
  })

  test("a later report cannot replace the original answer, even after history is reloaded", () => {
    const first = call({ status: "running", sessionID: "ses_child" })
    const start = { info: assistant, parts: [first] }
    const followUp = {
      info: { ...assistant, id: "next" },
      parts: [{ ...first, id: "again", messageID: "next", callID: "again", state: { ...first.state, input: { sessionID: "ses_child" } } }],
    }
    const earlier = { info: report({ text: "First" }), parts: [] }
    const late = { info: report({ id: "late", text: "Later" }), parts: [] }
    const history = [start, earlier, followUp, late]
    for (const records of [history, structuredClone(history)]) {
      const { messages, reports } = projectSubagentHistory(records, () => undefined)
      expect(reports.get("ses_child")).toMatchObject({ output: "First", reportedAt: 20 })
      expect(messages.map(({ info }) => info.id)).toEqual(["msg_assistant", "next", "late"])
      expect(readSubagentRun(messages[2].info)).toMatchObject({ called: true, output: "Later" })
    }
    for (const records of [[start, followUp], [start, followUp, late], [followUp, late]]) {
      expect(projectSubagentHistory(records, () => undefined).reports.get("ses_child")).toBe("unassigned")
    }
  })

  test("keeps only the reports of commands that started inside the loaded records", () => {
    const records = [
      { info: assistant, parts: [call({ status: "running", sessionID: "ses_child" })] },
      { info: report(), parts: [] },
      { info: report({ id: "msg_command", metadata: { source: "subagent", childID: "ses_command", state: "completed" } }), parts: [] },
      { info: report({ id: "msg_earlier", metadata: { source: "subagent", childID: "ses_earlier", state: "completed" } }), parts: [] },
      { info: report({ id: "msg_unknown", metadata: { source: "subagent", childID: "ses_unknown", state: "completed" } }), parts: [] },
    ]
    const startedAt = new Map([["ses_child", 6], ["ses_command", 7], ["ses_earlier", 1]])
    const { messages, reports } = projectSubagentHistory(records, (id) => startedAt.get(id))
    expect(messages.map((record) => record.info.id)).toEqual(["msg_assistant", "msg_command"])
    expect(reports.get("ses_child")).toMatchObject({ reportedAt: 20 })
    expect(reports.has("ses_command")).toBe(false)
  })

  test("a follow-up that reached the child and then failed still guards the original answer", () => {
    const failed: ToolPart = {
      ...call({}),
      state: { status: "error", input: { sessionID: "ses_child" }, error: "Cancelled", metadata: { sessionID: "ses_child" }, time: { start: 21, end: 22 } },
    }
    const { messages, reports } = projectSubagentHistory([
      { info: assistant, parts: [call({ status: "running", sessionID: "ses_child" })] },
      { info: report({ text: "First" }), parts: [] },
      { info: { ...assistant, id: "next" }, parts: [failed] },
      { info: report({ id: "late", text: "Later", time: { created: 30 } }), parts: [] },
    ], () => undefined)
    expect(reports.get("ses_child")).toMatchObject({ output: "First", reportedAt: 20 })
    expect(messages.map(({ info }) => info.id)).toEqual(["msg_assistant", "next", "late"])
  })

  test("keeps a command's report when a follow-up failed before reaching the child", () => {
    const failed: ToolPart = {
      ...call({}),
      state: { status: "error", input: { sessionID: "ses_child" }, error: "Subagent denied", time: { start: 6, end: 7 } },
    }
    const calling: AssistantMessage = { ...assistant, finish: "tool-calls" }
    const records = [{ info: calling, parts: [failed] }, { info: report(), parts: [] }]
    const { messages, reports } = projectSubagentHistory(records, () => 5)
    expect(messages.map(({ info }) => info.id)).toEqual(["msg_assistant", "msg_report"])
    expect(reports.has("ses_child")).toBe(false)
    expect(readSubagentRun(messages[1].info)?.called).toBeUndefined()
  })

  test("returns the same records when nothing is dropped", () => {
    const records = [{ info: report(), parts: [] }]
    expect(projectSubagentHistory(records, () => 20).messages).toBe(records)
})
})

describe("stopping a subagent", () => {
  const note = subagentCancellationNote({ childSessionID: "ses_child", description: "review changes" })

  test("the note explains the cancellation instead of forbidding the work", () => {
    expect(note.text).toContain('"review changes"')
    expect(note.text).toContain("ses_child")
    expect(note.text).toContain("the user cancelled it")
    expect(note.text).toContain("fine to delegate later")
    expect(/\bnever\b/i.test(note.text)).toBe(false)
  })

  test("the note is recognised by its metadata and found per child", () => {
    const message: SyntheticMessage = {
      id: "msg_note",
      sessionID: "ses_parent",
      role: "synthetic",
      time: { created: 30 },
      text: note.text,
      description: note.description,
      metadata: note.metadata,
    }
    expect(findSubagentCancellation([report(), message], "ses_child", { start: 25, end: 35 })).toBe(true)
    expect(findSubagentCancellation([message], "ses_other", { start: 25, end: 35 })).toBe(false)
    expect(findSubagentCancellation([report()], "ses_child", { start: 15, end: 35 })).toBe(false)
  })
})
