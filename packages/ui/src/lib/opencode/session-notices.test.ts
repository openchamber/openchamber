import { describe, expect, test } from "bun:test"

import { CONTEXT_METADATA_KEY } from "@/lib/messages/contextParts"

import { shellCancellationNote } from "./background-shell"
import type { Message, Metadata, SyntheticMessage } from "./model"
import { readSessionNotice, readSessionNoticePart, readStopSummary, sessionNoticePart, sessionNoticePlacement } from "./session-notices"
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
  test("video reports retain their owner and state through a folded tool part without exposing the wrapper", () => {
    for (const state of ["completed", "error", "cancelled"]) {
      const message = synthetic(undefined, { source: "generate_video", state, path: "cut.mp4", jobID: "video_clip" },
        `<background-result kind="video" id="video_clip" state="${state}">\nResult\n</background-result>`)
      const notice = readSessionNotice(message)
      if (!notice) throw new Error("Missing video notice")
      expect(notice).toEqual({ kind: "video", jobID: "video_clip", state, path: "cut.mp4", sessionID: "ses_1", messageID: "msg_1", text: "Result" })
      expect(readSessionNoticePart(sessionNoticePart(message, notice, "owner", "after"))).toEqual(notice)
    }
    expect(readSessionNotice(synthetic(undefined, { source: "generate_video", state: "running", jobID: "video_clip" }))).toBeUndefined()
  })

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

  describe("a hook notice", () => {
    test("only shows the current session's Stop summary for the last completed answer", () => {
      const summary = { sessionID: 'child', at: 200, status: 'warning', unsupported: true, count: 1 }
      expect(readStopSummary({ ...summary, reason: 'private' }, 'child', 190)).toEqual(summary)
      expect(readStopSummary(summary, 'fork', 190)).toBeUndefined()
      expect(readStopSummary(summary, 'child', 210)).toBeUndefined()
      expect(readStopSummary(summary, 'child', undefined)).toBeUndefined()
      expect(readStopSummary({ ...summary, at: 'bad' }, 'child', 190)).toBeUndefined()
      expect(readStopSummary({ ...summary, status: 'ok', unsupported: false }, 'child', 190)?.status).toBe('ok')
      expect(readStopSummary({ ...summary, status: 'error' }, 'child', 190)?.status).toBe('error')
    })
    const outcome = { hookId: "h1", hookName: "Guard", scope: "user", status: "ok" as const, exitCode: 0 };
    const hookMessage = (hookNotice: Metadata, text = "Hook details", description?: string) =>
      synthetic(description, { source: "openchamber-hooks", hookNotice }, text);

    test("keeps only valid results through Activity and drops free-form hook output", () => {
      const usage = { version: 1, component: "hindsight", code: "usage", recall: "late", docs: "updated", memory: "retained" }
      const records: Metadata[] = [
        { ...usage, topic: "task-notes", command: "private" },
        { ...usage, topic: "private text" }, { ...usage, topic: "a-" + "b".repeat(63) },
        { ...usage, memory: "privacy", topic: "private-topic" }, { ...usage, memory: "other" },
        { ...usage, recall: "other" }, { ...usage, docs: "other" }, { ...usage, version: 2 },
        { ...usage, component: "memory" }, { version: 1, component: "question", code: "checked" },
        { version: 1, component: "question", code: "question_clear", topic: "private-topic" },
      ]
      const message = hookMessage({ event: "Stop", status: "ok", outcomes: records.map((notice) =>
        ({ ...outcome, notice, reason: "private", stdout: "private" })) }, "private")
      const notice = readSessionNotice(message)!
      if (notice.kind !== "hook") throw new Error("Expected a hook")
      expect(notice.outcomes.map((item) => item.notice)).toEqual([
        { ...usage, topic: "task-notes" }, usage, usage, { ...usage, memory: "privacy" },
        undefined, undefined, undefined, undefined, undefined, undefined,
        { version: 1, component: "question", code: "question_clear" },
      ])
      const part = sessionNoticePart(message, notice, "owner", "after")
      expect(JSON.stringify(part)).not.toContain("private")
      expect(readSessionNoticePart(part)).toEqual(notice)
    })

    test("a malformed or unknown hook payload never falls back to plugin markdown", () => {
      const missing = readSessionNotice(synthetic("private description", { source: "openchamber-hooks" }, "private output"))
      expect(missing).toMatchObject({ kind: "hook", status: "error", failure: "invalid" })
      expect(JSON.stringify(missing)).not.toContain("private")
      const result = readSessionNotice(hookMessage({
        event: "Stop", status: "paused", outcomes: "bad",
      }, "private output", "private description"))
      expect(result).toMatchObject({ kind: "hook", status: "error" })
      expect(JSON.stringify(result)).not.toContain("private")
    })

    test("reads an event's status and outcomes from metadata without needing a description", () => {
      const text = "Hook blocked: UserPromptSubmit\n\n- Event: UserPromptSubmit\n- Status: blocked"
      const message = hookMessage({
        event: "UserPromptSubmit",
        status: "error",
        outcomes: [
          outcome,
          { hookId: "h2", hookName: "Slow hook", scope: "project", status: "error", timedOut: true, reason: "Hook timed out after 500ms" },
        ],
      }, text)
      const notice = readSessionNotice(message)!
      expect(notice).toEqual({
        kind: "hook",
        event: "UserPromptSubmit",
        status: "error",
        outcomes: [
          outcome,
          { hookId: "h2", hookName: "Slow hook", scope: "project", status: "error", timedOut: true },
        ],
        text: "",
      })
      expect(readSessionNoticePart(sessionNoticePart(message, notice, "owner", "after"))).toEqual(notice)
    })

    test("keeps a warning-only hook notice through Activity without requiring a new status enum", () => {
      const message = hookMessage({ event: "UserPromptSubmit", status: "error", warning: true,
        outcomes: [{ ...outcome, status: "error", warning: true, reason: "optional dependency failed" }] });
      const notice = readSessionNotice(message)!;
      expect(notice).toEqual({ kind: "hook", event: "UserPromptSubmit", status: "error", warning: true,
        outcomes: [{ ...outcome, status: "error", warning: true }], text: "" });
      expect(readSessionNoticePart(sessionNoticePart(message, notice, "owner", "after"))).toEqual(notice);
    });

    test("drops unknown outcome fields and defaults missing outcomes to an empty list", () => {
      expect(readSessionNotice(hookMessage({
        event: "Stop",
        status: "error",
        outcomes: [{ ...outcome, stdout: "secret", command: "rm -rf" }],
      }))).toEqual({ kind: "hook", event: "Stop", status: "error", outcomes: [outcome], text: "" })
      expect(readSessionNotice(hookMessage({ event: "Stop", status: "error" }))).toEqual({
        kind: "hook", event: "Stop", status: "error", outcomes: [], text: "",
      })
    })

    test("leaves SessionStart context alone and recognizes blocked notices", () => {
      expect(readSessionNotice(synthetic(undefined, { source: "openchamber-hooks", hook_event: "SessionStart" }, "policy"))).toBeUndefined()
      expect(readSessionNotice(hookMessage({ event: "Stop", status: "blocked" }, "detail", "Hook blocked: Stop"))?.kind).toBe("hook")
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

  describe("a background Code Mode script result", () => {
    const envelope = (state: "completed" | "error" | "cancelled", body: string, jobID = "cm_1") => (
      `<background-result kind="codemode" id="${jobID}" state="${state}">\n${body}\n</background-result>`
    )

    test("unwraps shell-like JSON output with real newlines and round-trips through Activity", () => {
      const body = JSON.stringify({
        exitCode: 0,
        wallTimeSeconds: 66.404,
        output: "\n--- tests ---\n$ bun test\nexit: 0\n",
      })
      const text = envelope("completed", body)
      const message = synthetic("Script", { source: "codemode", jobID: "cm_1", state: "completed" }, text)
      const notice = readSessionNotice(message)!
      expect(notice).toEqual({
        kind: "codemode",
        jobID: "cm_1",
        state: "completed",
        exitCode: 0,
        output: "",
        shell: { output: "--- tests ---\n$ bun test\nexit: 0" },
        text,
      })
      expect(readSessionNoticePart(sessionNoticePart(message, notice, "assistant_1", "after"))).toEqual(notice)
    })

    test("preserves non-zero exitCode, signal, or killed when the script job itself completed", () => {
      const body = JSON.stringify({ exitCode: 2, wallTimeSeconds: 1.5, output: "FAIL test.ts\nExpected 0" })
      const text = envelope("completed", body, "cm_2")
      const notice = readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_2", state: "completed" }, text))
      expect(notice).toEqual({
        kind: "codemode",
        jobID: "cm_2",
        state: "completed",
        exitCode: 2,
        output: "",
        shell: { output: "FAIL test.ts\nExpected 0" },
        text,
      })

      const signalText = envelope("completed", JSON.stringify({ exitCode: null, signal: "SIGTERM", wallTimeSeconds: 1.2, output: "partial\nline" }), "cm_2b")
      expect(readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_2b", state: "completed" }, signalText))).toEqual({
        kind: "codemode",
        jobID: "cm_2b",
        state: "completed",
        signal: "SIGTERM",
        output: "",
        shell: { output: "partial\nline" },
        text: signalText,
      })

      const killedText = envelope("completed", JSON.stringify({ exitCode: null, killed: "daemon stopped", wallTimeSeconds: 2, output: "" }), "cm_2c")
      expect(readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_2c", state: "completed" }, killedText))).toEqual({
        kind: "codemode",
        jobID: "cm_2c",
        state: "completed",
        output: "",
        shell: { output: "", killed: "daemon stopped" },
        text: killedText,
      })
    })

    test("keeps signal, killed reason and full output path as data, without app labels, through Activity", () => {
      const body = `${JSON.stringify({ exitCode: null, signal: "SIGKILL", killed: "timeout", fullOutputPath: "/tmp/out.log", wallTimeSeconds: 3, output: "partial" })}\nLogs:\ndone`
      const text = envelope("completed", body, "cm_2d")
      const message = synthetic("Script", { source: "codemode", jobID: "cm_2d", state: "completed" }, text)
      const notice = readSessionNotice(message)!
      expect(notice).toEqual({
        kind: "codemode",
        jobID: "cm_2d",
        state: "completed",
        signal: "SIGKILL",
        output: "",
        shell: { output: "partial", killed: "timeout", fullOutputPath: "/tmp/out.log", tail: "Logs:\ndone" },
        text,
      })
      expect(readSessionNoticePart(sessionNoticePart(message, notice, "assistant_1", "after"))).toEqual(notice)
    })

    test("pretty-prints non-shell JSON objects and arrays instead of treating them as shell results", () => {
      const objectText = envelope("completed", JSON.stringify({ updated: 3, files: ["a.ts", "b.ts"] }), "cm_3")
      const objectNotice = readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_3", state: "completed" }, objectText))
      expect(objectNotice).toEqual({
        kind: "codemode",
        jobID: "cm_3",
        state: "completed",
        output: '```json\n{\n  "updated": 3,\n  "files": [\n    "a.ts",\n    "b.ts"\n  ]\n}\n```',
        text: objectText,
      })
      expect(objectNotice).not.toHaveProperty("exitCode")

      const arrayText = envelope("completed", JSON.stringify(["one", "two"]), "cm_4")
      expect(readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_4", state: "completed" }, arrayText))).toMatchObject({
        kind: "codemode",
        output: '```json\n[\n  "one",\n  "two"\n]\n```',
      })
    })

    test("keeps extra fields alongside multiline output and trailing logs", () => {
      const body = `${JSON.stringify({ task: "lint", output: "line 1\nline 2" })}\n\nLogs:\nchecked 2 files`
      const text = envelope("completed", body, "cm_5")
      const notice = readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_5", state: "completed" }, text))
      expect(notice).toMatchObject({
        kind: "codemode",
        output: '```json\n{\n  "task": "lint"\n}\n```\n\n```text\nline 1\nline 2\n```\n\n```text\nLogs:\nchecked 2 files\n```',
      })
    })

    test("preserves newlines in plain text, error, and cancelled notices, and handles empty bodies and backticks", () => {
      const plainText = envelope("completed", "Step 1\n```sh\necho hi\n```\nStep 2", "cm_6")
      expect(readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_6", state: "completed" }, plainText))).toMatchObject({
        kind: "codemode",
        state: "completed",
        output: "````text\nStep 1\n```sh\necho hi\n```\nStep 2\n````",
      })

      const errorText = envelope("error", "TypeError: boom\n    at execute:4:12", "cm_7")
      expect(readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_7", state: "error" }, errorText))).toMatchObject({
        kind: "codemode",
        state: "error",
        output: "```text\nTypeError: boom\n    at execute:4:12\n```",
      })

      const cancelledText = envelope("cancelled", "Interrupted by server restart.", "cm_8")
      expect(readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_8", state: "cancelled" }, cancelledText))).toMatchObject({
        kind: "codemode",
        state: "cancelled",
        output: "```text\nInterrupted by server restart.\n```",
      })

      const emptyText = envelope("completed", "", "cm_9")
      expect(readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_9", state: "completed" }, emptyText))).toMatchObject({
        kind: "codemode",
        state: "completed",
        output: "",
      })
    })

    test("falls back to a plain plugin notice when codemode metadata is incomplete", () => {
      expect(readSessionNotice(synthetic("Script", { source: "codemode", state: "completed" }, "body"))?.kind).toBe("plugin")
      expect(readSessionNotice(synthetic("Script", { source: "codemode", jobID: "cm_1", state: "unknown" }, "body"))?.kind).toBe("plugin")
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
