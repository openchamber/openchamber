import { describe, expect, test } from "bun:test"

import {
  findShellCancellation,
  findShellCompletion,
  readShellCancellation,
  shellCancellationNote,
  readBackgroundShellID,
  readShellCompletion,
  runningShellFromWire,
  shellCompletionFailed,
  shellTitleFromCallInput,
} from "./background-shell"
import type { Message, SyntheticMessage, ToolPart } from "./model"

const call = (state: ToolPart["state"]): ToolPart => ({
  id: "prt_1",
  sessionID: "ses_1",
  messageID: "msg_1",
  type: "tool",
  callID: "call_1",
  tool: "shell",
  state,
})

const completion = (overrides: Partial<SyntheticMessage> = {}): SyntheticMessage => ({
  id: "msg_done",
  sessionID: "ses_1",
  role: "synthetic",
  time: { created: 5000 },
  text: '<shell id="job_1" state="completed" command="sleep 1">\n5 minutes elapsed\n</shell>',
  metadata: { source: "shell", shellID: "sh_1", jobID: "job_1", state: "completed", truncated: false, exit: 0 },
  ...overrides,
})

describe("readBackgroundShellID", () => {
  test("reads the shell of a call OpenCode moved to the background", () => {
    const part = call({
      status: "completed",
      input: { command: "sleep 300", background: true },
      output: "Command moved to the background (shell ID: sh_1).",
      metadata: { status: "running", shellID: "sh_1", truncated: false },
      time: { start: 1000, end: 1100 },
    })
    expect(readBackgroundShellID(part)).toBe("sh_1")
  })

  test("ignores a command that ran in the foreground", () => {
    const part = call({
      status: "completed",
      input: { command: "ls" },
      output: "a",
      metadata: { status: "completed", shellID: "sh_2", exit: 0, truncated: false },
      time: { start: 1000, end: 1100 },
    })
    expect(readBackgroundShellID(part)).toBeUndefined()
    expect(readBackgroundShellID(call({ status: "running", input: { command: "ls" }, time: { start: 1 } }))).toBeUndefined()
  })
})

describe("readShellCompletion", () => {
  test("unwraps the envelope and keeps the exit status", () => {
    expect(readShellCompletion(completion())).toEqual({
      shellID: "sh_1",
      state: "completed",
      exit: 0,
      signal: undefined,
      timeout: undefined,
      output: "5 minutes elapsed",
      endedAt: 5000,
    })
  })

  test("unwraps the background-result envelope OpenCode 2.4 sends, and only a shell one", () => {
    const text = '<background-result kind="shell" id="job_1" state="completed" command="sleep 1">\n5 minutes elapsed\n</background-result>'
    expect(readShellCompletion(completion({ text }))?.output).toBe("5 minutes elapsed")
    const subagent = '<background-result kind="subagent" sessionID="ses_1" state="completed">\nDone\n</background-result>'
    expect(readShellCompletion(completion({ text: subagent }))?.output).toBe(subagent)
  })

  test("null exit details do not discard a completion", () => {
    expect(readShellCompletion(completion({
      metadata: { source: "shell", shellID: "sh_1", state: "completed", exit: null, signal: null, timeout: null },
    }))).toMatchObject({ shellID: "sh_1", state: "completed", exit: undefined, signal: undefined, timeout: undefined })
  })

  test("a non-zero exit, a signal, a timeout and a cancel all count as failed", () => {
    const read = (metadata: SyntheticMessage["metadata"]) => {
      const result = readShellCompletion(completion({ metadata }))
      if (!result) throw new Error("expected a completion")
      return result
    }
    expect(shellCompletionFailed(read({ source: "shell", shellID: "sh_1", state: "completed", exit: 0 }))).toBe(false)
    expect(shellCompletionFailed(read({ source: "shell", shellID: "sh_1", state: "completed", exit: 2 }))).toBe(true)
    expect(shellCompletionFailed(read({ source: "shell", shellID: "sh_1", state: "completed", signal: "SIGTERM" }))).toBe(true)
    expect(shellCompletionFailed(read({ source: "shell", shellID: "sh_1", state: "completed", timeout: true }))).toBe(true)
    expect(shellCompletionFailed(read({ source: "shell", shellID: "sh_1", state: "cancelled" }))).toBe(true)
  })

  test("finds the completion of one command among a session's messages", () => {
    const other = completion({ id: "msg_other", metadata: { source: "shell", shellID: "sh_9", state: "completed" } })
    const user: Message = { id: "msg_user", sessionID: "ses_1", role: "user", time: { created: 1 } }
    expect(findShellCompletion([user, completion(), other], "sh_1")?.output).toBe("5 minutes elapsed")
    expect(findShellCompletion([user, other], "sh_1")).toBeUndefined()
  })
})

describe("runningShellFromWire", () => {
  const info = {
    id: "sh_1",
    status: "running",
    command: "sleep 300",
    file: "/tmp/sh_1.out",
    metadata: { sessionID: "ses_1", callID: "call_sh_1" },
    time: { started: 1000 },
  }

  test("keeps running commands started for a session and the call that started them", () => {
    expect(runningShellFromWire(info)).toEqual({
      id: "sh_1",
      sessionID: "ses_1",
      command: "sleep 300",
      file: "/tmp/sh_1.out",
      startedAt: 1000,
      callID: "call_sh_1",
    })
    expect(runningShellFromWire({ ...info, metadata: { sessionID: "ses_1" } })).toEqual({
      id: "sh_1",
      sessionID: "ses_1",
      command: "sleep 300",
      file: "/tmp/sh_1.out",
      startedAt: 1000,
    })
  })

  test("drops exited commands and commands without a session", () => {
    expect(runningShellFromWire({ ...info, status: "exited" })).toBeUndefined()
    expect(runningShellFromWire({ ...info, metadata: {} })).toBeUndefined()
  })
})

describe("shellTitleFromCallInput", () => {
  test("reads the short description a shell call carried, trimmed", () => {
    expect(shellTitleFromCallInput({ command: "bun run dev", description: " Start the dev server " })).toBe("Start the dev server")
  })

  test("leaves commands without a description or command unnamed", () => {
    expect(shellTitleFromCallInput({ command: "bun run dev", background: true, workdir: "/repo" })).toBeUndefined()
    expect(shellTitleFromCallInput({ command: "bun run dev", description: "  " })).toBeUndefined()
    expect(shellTitleFromCallInput({ description: "Only a title" })).toBeUndefined()
    expect(shellTitleFromCallInput(undefined)).toBeUndefined()
  })
})

describe("stopping a background command", () => {
  const note = shellCancellationNote([{ shellID: "sh_1", command: "bun run dev" }])
  const noteMessage = (metadata: SyntheticMessage["metadata"]): SyntheticMessage => ({
    id: "msg_note",
    sessionID: "ses_1",
    role: "synthetic",
    time: { created: 4000 },
    text: "",
    metadata,
  })

  test("the note explains the error instead of forbidding the command", () => {
    expect(note.text).toContain("bun run dev")
    expect(note.text).toContain("sh_1")
    expect(note.text).toContain("Shell.NotFoundError")
    expect(note.text).toContain("the user cancelled it")
    expect(note.text).toContain("fine to run later")
    expect(/\bnever\b/i.test(note.text)).toBe(false)
  })

  test("the note is recognised by its metadata and found per shell", () => {
    const message: SyntheticMessage = {
      id: "msg_note",
      sessionID: "ses_1",
      role: "synthetic",
      time: { created: 4000 },
      text: note.text,
      description: note.description,
      metadata: note.metadata,
    }
    expect(readShellCancellation(message)).toEqual({ shellIDs: ["sh_1"], stoppedAt: 4000 })
    expect(readShellCancellation(completion())).toBeUndefined()
    expect(findShellCancellation([completion(), message], "sh_1")).toEqual({ stoppedAt: 4000 })
    expect(findShellCancellation([message], "sh_2")).toBeUndefined()
  })

  test("commands stopped together share one note that names each of them", () => {
    const grouped = shellCancellationNote([
      { shellID: "sh_1", command: "bun run dev" },
      { shellID: "sh_2", command: "bun run watch" },
    ])
    expect(grouped.text).toContain("`bun run dev` (shell ID: sh_1)")
    expect(grouped.text).toContain("`bun run watch` (shell ID: sh_2)")
    expect(grouped.text).toContain("fine to run later")
    expect(/\bnever\b/i.test(grouped.text)).toBe(false)
    const message = noteMessage(grouped.metadata)
    expect(findShellCancellation([message], "sh_1")).toEqual({ stoppedAt: 4000 })
    expect(findShellCancellation([message], "sh_2")).toEqual({ stoppedAt: 4000 })
  })

  test("a note written before stops were grouped still marks its shell stopped", () => {
    const message = noteMessage({ openchamberShellCancellation: { shellID: "sh_old" } })
    expect(readShellCancellation(message)).toEqual({ shellIDs: ["sh_old"], stoppedAt: 4000 })
    expect(readShellCancellation(noteMessage({ openchamberShellCancellation: { shellIDs: [] } }))).toBeUndefined()
  })
})
