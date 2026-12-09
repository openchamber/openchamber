import { describe, expect, test } from "bun:test"

import { CONTEXT_METADATA_KEY } from "@/lib/messages/contextParts"

import { shellCancellationNote } from "./background-shell"
import type { Message, Metadata, SyntheticMessage } from "./model"
import { readSessionNotice, readSessionNoticePart, sessionNoticePart, sessionNoticePlacement } from "./session-notices"
import { subagentCancellationNote } from "./subagent-run"

const synthetic = (description: string | undefined, metadata?: Metadata, text = "model text"): Message => {
  const message: SyntheticMessage = { id: "msg_1", sessionID: "ses_1", role: "synthetic", time: { created: 5 }, text }
  if (description !== undefined) message.description = description
  if (metadata) message.metadata = metadata
  return message
}

const instructionsUpdate = (sources: string[], text = "updated"): Message => ({
  id: "msg_2",
  sessionID: "ses_1",
  role: "system",
  time: { created: 5 },
  text,
  description: `Instructions updated: ${sources.join(", ")}`,
  metadata: { notice: "instructions", instructionSources: sources },
})

describe("readSessionNotice: shown", () => {
  test("an answer from a lead's digest and a hand-over read from their metadata, with or without a description", () => {
    expect(readSessionNotice(synthetic(undefined, { openchamberLeadAnswer: { question: "Which license?", answer: "MIT" } }, "answer text"))).toEqual({
      kind: "lead-answer",
      answers: [{ question: "Which license?", answer: "MIT" }],
      suggestions: [],
      text: "answer text",
    })
    expect(readSessionNotice(synthetic(undefined, { openchamberLeadAnswer: {
      answers: [{ id: "relay", question: "Relay", answer: "Keep", note: "until v3" }, { id: "license", question: "License", note: "ask legal" }],
      suggestions: [],
    } }, "noted text"))).toEqual({
      kind: "lead-answer",
      answers: [{ question: "Relay", answer: "Keep", note: "until v3" }, { question: "License", note: "ask legal" }],
      suggestions: [],
      text: "noted text",
    })
    const reply = { answers: [], suggestions: [{ item: "Speed up CI", accepted: true }] }
    expect(readSessionNotice(synthetic(undefined, { openchamberLeadAnswer: reply }, "reply text"))).toEqual({ kind: "lead-answer", ...reply, text: "reply text" })
    expect(readSessionNotice(synthetic("Handed over: README intro", { source: "openchamber-lead-handover", sessionID: "ses_2", title: "README intro" }))).toEqual({
      kind: "lead-handover",
      title: "README intro",
      text: "model text",
    })
  })

  test("a move reads the new working folder from the text", () => {
    const text = "The environment you are running in is now:\n<env>\n  Working directory: /repo/.worktrees/fix-login\n</env>"
    expect(readSessionNotice(instructionsUpdate(["core/environment", "core/skill-guidance"], text))).toEqual({
      kind: "moved",
      folder: "/repo/.worktrees/fix-login",
      text,
    })
    expect(readSessionNotice(instructionsUpdate(["core/environment"]))).toEqual({ kind: "moved", folder: null, text: "updated" })
  })

  test("a plugin's notice reads its description as it is", () => {
    expect(readSessionNotice(synthetic("Retry round 3 · waiting for quota reset"))).toEqual({
      kind: "plugin",
      label: "Retry round 3 · waiting for quota reset",
      text: "model text",
    })
  })

  test("a restart", () => {
    expect(readSessionNotice(synthetic("Continuing after restart", { notice: "restart" }))?.kind).toBe("restart")
  })

  describe("a pull request wake", () => {
    const url = "https://github.com/acme/app/pull/7"
    const text = `<openchamber-pull-request url="${url}" number="7">\nPull request #7: a check failed (lint).\nYou are no longer watching it.\n</openchamber-pull-request>`

    test("reads what changed from the metadata and the number from the envelope", () => {
      const metadata = { source: "openchamber-pr-watch", url, events: ["checks-failed", "activity"], failedChecks: ["lint"], authors: ["bob"] }
      expect(readSessionNotice(synthetic("Pull request #7: a check failed (lint)", metadata, text))).toEqual({
        kind: "pull-request",
        url,
        number: 7,
        events: ["checks-failed", "activity"],
        failedChecks: ["lint"],
        authors: ["bob"],
        text,
      })
    })

    test("a message written before the names were in the metadata reads without them", () => {
      const notice = readSessionNotice(synthetic("Pull request #7: merged", { source: "openchamber-pr-watch", url, events: ["merged"] }, text))
      expect(notice).toMatchObject({ kind: "pull-request", number: 7, failedChecks: [], authors: [] })
    })

    test("keeps a merge queue removal structured in Activity with or without a reason", () => {
      const removalText = `<openchamber-pull-request url="${url}" number="7">\nPull request #7: removed from the merge queue.\n</openchamber-pull-request>`
      const variants: Metadata[] = [{}, { queueRemovalReason: "Required check failed" }]
      for (const details of variants) {
        const metadata = { source: "openchamber-pr-watch", url, events: ["queue-removed"], ...details }
        const message = synthetic("Pull request #7: removed from the merge queue", metadata, removalText)
        const notice = readSessionNotice(message)!
        expect(Object.hasOwn(notice, "queueRemovalReason")).toBe(Object.hasOwn(details, "queueRemovalReason"))
        expect(readSessionNoticePart(sessionNoticePart(message, notice, "assistant_1", "after"))).toEqual({
          kind: "pull-request",
          url,
          number: 7,
          events: ["queue-removed"],
          failedChecks: [],
          authors: [],
          ...details,
          text: removalText,
        })
      }
    })

    test("a wait ended because the pull request could not be read is a pull request row", () => {
      const metadata = { source: "openchamber-pr-watch", url, events: ["unreadable"] }
      const notice = readSessionNotice(synthetic("Pull request #7: OpenChamber could not read it for 30 minutes", metadata, text))
      expect(notice).toMatchObject({ kind: "pull-request", number: 7, events: ["unreadable"] })
    })

    test("an event this build does not know stays a plain notice", () => {
      const metadata = { source: "openchamber-pr-watch", url, events: ["reopened"] }
      expect(readSessionNotice(synthetic("Pull request #7: reopened", metadata, text))?.kind).toBe("plugin")
    })
  })

  describe("an extension wait's wake", () => {
    const text = `<openchamber-wait source="wait-kit/timer" wait="wait_1" outcome="fired">\nTimer (8 s) fired.\n8 seconds passed\n</openchamber-wait>`
    const summary = "8 seconds passed\nThe second line the description leaves out"
    const metadata = { source: "openchamber-wait", waitId: "wait_1", extension: "wait-kit", type: "timer", title: "Timer", label: "8 s", outcome: "fired", subject: "Timer (8 s)", summary }

    test("reads the wait's name and the whole report, and survives as an Activity row", () => {
      const message = synthetic("Timer (8 s): 8 seconds passed", metadata, text)
      const notice = readSessionNotice(message)!
      expect(notice).toEqual({ kind: "extension-wait", subject: "Timer (8 s)", outcome: "fired", summary, text })
      expect(readSessionNoticePart(sessionNoticePart(message, notice, "assistant_1", "after"))).toEqual(notice)
    })

    test("marks the built-in timer by its minutes, so the row names it in the user's language", () => {
      const builtIn = { ...metadata, extension: null, minutes: 6, subject: "Timer (6 min)", summary: "6 minutes passed." }
      const message = synthetic("Timer (6 min): 6 minutes passed.", builtIn, text)
      const notice = readSessionNotice(message)!
      expect(notice).toMatchObject({ kind: "extension-wait", timerMinutes: 6 })
      expect(readSessionNoticePart(sessionNoticePart(message, notice, "assistant_1", "after"))).toEqual(notice)
      // An extension's own timer keeps its own words.
      expect(readSessionNotice(synthetic("Timer (8 s): 8 seconds passed", { ...metadata, minutes: 6 }, text))).not.toHaveProperty("timerMinutes")
    })

    test("marks the built-in script by its minutes, and keeps what the script returned", () => {
      const script = { ...metadata, extension: null, type: "script", title: "Script", label: "every 5 minutes", minutes: 5, subject: "Script (every 5 minutes)", summary: "<ready>" }
      const notice = readSessionNotice(synthetic("Script (every 5 minutes): <ready>", script, text))!
      expect(notice).toMatchObject({ kind: "extension-wait", scriptMinutes: 5, summary: "<ready>" })
      expect(notice).not.toHaveProperty("timerMinutes")
    })

    test("an outcome this build does not know stays a plain notice", () => {
      expect(readSessionNotice(synthetic("Timer (8 s): snoozed", { ...metadata, outcome: "snoozed" }, text))?.kind).toBe("plugin")
    })
  })

  test("a !command that could not start", () => {
    expect(readSessionNotice(synthetic("npm run dev", { source: "shell", state: "error" }))).toEqual({
      kind: "command-failed",
      command: "npm run dev",
      text: "model text",
    })
  })
})

describe("readSessionNotice: hidden", () => {
  test("a message without a description, or an empty one", () => {
    expect(readSessionNotice(synthetic(undefined))).toBeUndefined()
    expect(readSessionNotice(synthetic("  "))).toBeUndefined()
  })

  test("the rest about the session's instructions", () => {
    expect(readSessionNotice(instructionsUpdate(["core/mcp-guidance", "core/skill-guidance", "core/date"]))).toBeUndefined()
    expect(readSessionNotice(synthetic("Loaded packages/ui/AGENTS.md", { instruction: { paths: ["/repo/packages/ui/AGENTS.md"] } }))).toBeUndefined()
  })

  test("composer context", () => {
    const context = { [CONTEXT_METADATA_KEY]: { kind: "terminal", terminalId: "t1", terminalLabel: "Terminal", startLine: 1, endLine: 2, output: "ls" } }
    expect(readSessionNotice(synthetic("Terminal", context))).toBeUndefined()
  })

  test("a subagent report and a dispatched session's result", () => {
    expect(readSessionNotice(synthetic("review", { source: "subagent", childID: "ses_c", state: "completed" }))).toBeUndefined()
    expect(readSessionNotice(synthetic("Fix it", { source: "openchamber-session", sessionID: "ses_d", state: "completed" }))).toBeUndefined()
  })

  test("a background command's completion", () => {
    expect(readSessionNotice(synthetic("ls", { source: "shell", shellID: "sh_1", state: "error" }))).toBeUndefined()
  })

  test("the notes that the user stopped a subagent or a command", () => {
    const subagent = subagentCancellationNote({ childSessionID: "ses_c", description: "review" })
    const shell = shellCancellationNote([{ shellID: "sh_1", command: "ls" }])
    expect(readSessionNotice(synthetic(subagent.description, subagent.metadata))).toBeUndefined()
    expect(readSessionNotice(synthetic(shell.description, shell.metadata))).toBeUndefined()
  })

  test("ACP embedded context", () => {
    expect(readSessionNotice(synthetic("ACP embedded context"))).toBeUndefined()
  })
})

describe("sessionNoticePart", () => {
  test("round-trips the notice through the Activity row", () => {
    const message = synthetic("Waiting for quota reset")
    const notice = readSessionNotice(message)!
    const part = sessionNoticePart(message, notice, "msg_step", "after")

    expect(part.messageID).toBe("msg_step")
    expect(readSessionNoticePart(part)).toEqual(notice)
    expect(sessionNoticePlacement(part)).toBe("after")
  })
})
