import { describe, expect, test } from "bun:test"

import type { Metadata, SyntheticMessage } from "./model"
import { readDispatchedSessionResult } from "./dispatched-session"
import { isBackgroundReportEntry, isSkippedTimelineMessage } from "@/components/chat/lib/timelineRoles"
import { readWake } from "@/components/chat/message/wake"

// The shape `web/server/lib/dispatch-results` admits into the dispatching session.
const result = (overrides: Partial<SyntheticMessage> = {}): SyntheticMessage => ({
  id: "msg_result",
  sessionID: "ses_parent",
  role: "synthetic",
  time: { created: 30 },
  text: '<openchamber-session sessionID="ses_child" state="completed" title="Fix the toolbar">\n## Done\n\nToolbar fixed.\n</openchamber-session>',
  description: "Fix the toolbar",
  metadata: { source: "openchamber-session", sessionID: "ses_child", state: "completed", title: "Fix the toolbar" },
  ...overrides,
})

describe("readDispatchedSessionResult", () => {
  test("reads the session, state, title and unwrapped answer", () => {
    expect(readDispatchedSessionResult(result())).toEqual({
      sessionID: "ses_child",
      state: "completed",
      title: "Fix the toolbar",
      output: "## Done\n\nToolbar fixed.",
      reportedAt: 30,
    })
  })

  test("reads the status the child reported and ignores an unknown one", () => {
    const withStatus = (status: string) => result({ metadata: { source: "openchamber-session", sessionID: "ses_child", state: "completed", status } })
    expect(readDispatchedSessionResult(withStatus("waiting"))?.status).toBe("waiting")
    expect(readDispatchedSessionResult(withStatus("thinking"))?.status).toBeUndefined()
  })

  test("reads the machine a result came from, from its origin or from the envelope", () => {
    const fromMachine = result({
      text: '<openchamber-session sessionID="ses_child" state="completed" title="Fix the toolbar" machine="Bo&quot;s &amp; box">\nToolbar fixed.\n</openchamber-session>',
      metadata: { source: "openchamber-session", sessionID: "ses_child", state: "completed", origin: { kind: "node", id: "a1b2c3d4e5f6", name: "island" } },
    })
    expect(readDispatchedSessionResult(fromMachine)?.machine).toEqual({ id: "a1b2c3d4e5f6", name: "island" })
    expect(readDispatchedSessionResult({ ...fromMachine, metadata: { source: "openchamber-session", sessionID: "ses_child", state: "completed" } })?.machine).toEqual({ name: 'Bo"s & box' })
    expect(readDispatchedSessionResult(result())?.machine).toBeUndefined()
  })

  test("keeps text without the envelope as it is", () => {
    expect(readDispatchedSessionResult(result({ text: "plain" }))?.output).toBe("plain")
  })
})

describe("timeline roles", () => {
  test("a dispatched session's result is shown and opens a turn", () => {
    expect(isBackgroundReportEntry(result())).toBe(true)
    expect(isSkippedTimelineMessage(result())).toBe(false)
  })

  test("a quiet waiting note stays out of the timeline, one that wakes the lead and other reports show", () => {
    const withStatus = (status: string, extra: Metadata = {}) => result({ metadata: { source: "openchamber-session", sessionID: "ses_child", state: "completed", status, ...extra } })
    expect(isBackgroundReportEntry(withStatus("waiting"))).toBe(false)
    expect(isSkippedTimelineMessage(withStatus("waiting"))).toBe(true)
    expect(isSkippedTimelineMessage(withStatus("waiting", { wakesLead: true }))).toBe(false)
    for (const status of ["done", "needs-decision", "failed"]) expect(isSkippedTimelineMessage(withStatus(status))).toBe(false)
  })

  test("other synthetic messages stay hidden", () => {
    expect(isBackgroundReportEntry(result({ metadata: undefined }))).toBe(false)
    expect(isSkippedTimelineMessage(result({ metadata: undefined }))).toBe(true)
  })
})

describe("transcript row title", () => {
  const titleOf = (state: string, status?: string, title?: string, wakesLead?: true) => {
    const metadata: Metadata = { source: "openchamber-session", sessionID: "ses_child", state }
    if (status) metadata.status = status
    if (wakesLead) metadata.wakesLead = true
    if (title) metadata.title = title
    const wake = readWake(result({ metadata }), (key) => key)
    return [wake?.title, wake?.failed]
  }

  test("says what the child reported, and falls back to how its turn ended when it reported nothing", () => {
    expect(titleOf("completed", "waiting", "Fix the toolbar", true)).toEqual(["chat.dispatchedSession.waiting", false])
    expect(titleOf("completed", "waiting", "Fix the toolbar")).toEqual([undefined, undefined])
    expect(titleOf("completed", "needs-decision")).toEqual(["chat.dispatchedSession.needsDecisionUntitled", false])
    expect(titleOf("completed", "failed", "Fix the toolbar")).toEqual(["chat.dispatchedSession.failed", true])
    expect(titleOf("completed", "done", "Fix the toolbar")).toEqual(["chat.dispatchedSession.completed", false])
    expect(titleOf("error", undefined, "Fix the toolbar")).toEqual(["chat.dispatchedSession.failed", true])
    expect(titleOf("completed")).toEqual(["chat.dispatchedSession.completedUntitled", false])
  })
})

describe("subagent wake name", () => {
  const run = (metadata: Metadata, description?: string) => ({
    id: "msg_run", sessionID: "ses_parent", role: "synthetic" as const, time: { created: 40 }, text: "",
    description, metadata,
  })

  test("names the agent through the catalog when the run has no description", () => {
    const message = run({ source: "subagent", childID: "ses_child", state: "completed", agent: "build" });
    const agents = [{ name: "build", displayName: "Race Engineer", native: true }]
    expect(readWake(message, (key) => key, agents)?.name).toBe("Race Engineer")
    expect(readWake(message, (key) => key, [{ name: "plan", displayName: "Plan", native: true }])?.name).toBe("build")
    expect(readWake(run({ source: "subagent", childID: "ses_child", state: "completed", agent: "build" }, "Survey the toolbars"), (key) => key, agents)?.name)
      .toBe("Survey the toolbars")
  })
})
