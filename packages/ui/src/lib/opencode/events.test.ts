import { describe, expect, test } from "bun:test"
import type { OpenCodeEvent } from "@opencode/client"

import { partIds } from "./model"
import { messageIdFromEvent, routeWireEvent, syncEventMessageID, syncEventSessionID, translateWireEvent } from "./events"

const base = { id: "evt_1", created: 1000, location: { directory: "/repo" } }
const durable = { aggregateID: "ses_1", seq: 1, version: 1 as const }

describe("translateWireEvent", () => {
  test("session.created becomes a full session with zeroed usage", () => {
    const [event] = translateWireEvent({
      ...base,
      type: "session.created",
      durable,
      data: {
        sessionID: "ses_1",
        projectID: "proj_1",
        location: { directory: "/repo" },
        slug: "one",
        title: "One",
        agent: "build",
        version: "2.0.2",
      },
    })
    expect(event).toEqual({
      type: "session.created",
      properties: {
        info: {
          id: "ses_1",
          projectID: "proj_1",
          directory: "/repo",
          title: "One",
          agent: "build",
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: 1000, updated: 1000 },
        },
      },
    })
  })

  test("session.created of a workflow agent names the session that ran it as the parent", () => {
    const [event] = translateWireEvent({
      ...base,
      type: "session.created",
      durable,
      data: {
        sessionID: "ses_agent",
        projectID: "proj_1",
        location: { directory: "/repo" },
        slug: "agent",
        version: "2.3.0",
        metadata: { openchamber: { kind: "workflow-agent", parentID: "ses_parent" } },
      },
    })
    expect(event?.type === "session.created" && event.properties.info.parentID).toBe("ses_parent")
  })

  test("session.forked carries the fork and parent ids (2.x sends no session.created for a fork)", () => {
    const forked = translateWireEvent({
      ...base,
      type: "session.forked",
      durable: { ...durable, version: 2 as const },
      data: {
        sessionID: "ses_fork",
        parentID: "ses_1",
        boundary: { type: "through", messageID: "msg_1" },
      },
    })
    expect(forked).toEqual([{ type: "session.forked", properties: { sessionID: "ses_fork", parentID: "ses_1" } }])
    expect(syncEventSessionID(forked[0])).toBe("ses_fork")
  })

  test("session lifecycle events patch the session and emit switch messages", () => {
    const renamed = translateWireEvent({ ...base, type: "session.renamed", durable, data: { sessionID: "ses_1", title: "New" } })
    expect(renamed).toEqual([{ type: "session.patched", properties: { sessionID: "ses_1", patch: { title: "New", time: { updated: 1000 } } } }])

    const metadata = translateWireEvent({ ...base, type: "session.metadata.updated", durable, data: { sessionID: "ses_1", metadata: { openchamber: { goal: { id: "g1" } } } } })
    expect(metadata).toEqual([{ type: "session.patched", properties: { sessionID: "ses_1", patch: { metadata: { openchamber: { goal: { id: "g1" } } } } } }])

    const agent = translateWireEvent({ ...base, type: "session.agent.selected", durable, data: { sessionID: "ses_1", agent: "plan", previous: "build" } })
    expect(agent[0]).toEqual({ type: "session.patched", properties: { sessionID: "ses_1", patch: { agent: "plan", time: { updated: 1000 } } } })
    expect(agent[1]).toMatchObject({ type: "message.updated", properties: { info: { id: "msg_1", role: "agent-switched", agent: "plan", previous: "build" } } })

    const model = translateWireEvent({ ...base, type: "session.model.selected", durable, data: { sessionID: "ses_1", model: { providerID: "p", id: "m" } } })
    expect(model[0]).toEqual({ type: "session.patched", properties: { sessionID: "ses_1", patch: { model: { providerID: "p", id: "m" }, time: { updated: 1000 } } } })

    const cleared = translateWireEvent({ ...base, type: "session.revert.cleared", durable, data: { sessionID: "ses_1" } })
    expect(cleared).toEqual([{ type: "session.patched", properties: { sessionID: "ses_1", patch: { revert: null } } }])
  })

  test("a committed revert trims from the boundary before dropping the marker", () => {
    const committed = translateWireEvent({ ...base, type: "session.revert.committed", durable, data: { sessionID: "ses_1", to: "msg_u2" } })
    expect(committed).toEqual([
      { type: "session.revert.committed", properties: { sessionID: "ses_1", to: "msg_u2" } },
      { type: "session.patched", properties: { sessionID: "ses_1", patch: { revert: null } } },
    ])
    expect(syncEventSessionID(committed[0])).toBe("ses_1")
  })

  test("an interruption settles the session unless OpenCode is shutting down", () => {
    const user = translateWireEvent({ ...base, type: "session.execution.interrupted", durable, data: { sessionID: "ses_1", reason: "user" } })
    expect(user.map((e) => e.type)).toEqual(["session.patched", "session.idle"])
    expect(user[0]).toMatchObject({ properties: { patch: { outcome: "interrupted", time: { idle: 1000 } } } })
    const inactivity = translateWireEvent({ ...base, type: "session.execution.interrupted", durable, data: { sessionID: "ses_1", reason: "inactivity" } })
    expect(inactivity.map((e) => e.type)).toEqual(["session.patched", "session.idle"])
    // A shutdown keeps the turn resumable: no outcome, no idle, no local
    // interruption mark; the reconnect status snapshot decides.
    const shutdown = translateWireEvent({ ...base, type: "session.execution.interrupted", durable, data: { sessionID: "ses_1", reason: "shutdown" } })
    expect(shutdown).toEqual([])
  })

  test("execution outcomes settle status and record the outcome", () => {
    const failed = translateWireEvent({
      ...base,
      type: "session.execution.failed",
      durable,
      data: { sessionID: "ses_1", error: { type: "provider", message: "boom" } },
    })
    expect(failed.map((e) => e.type)).toEqual(["session.patched", "session.error"])
    expect(failed[0]).toMatchObject({ properties: { patch: { outcome: "failed", time: { idle: 1000 } } } })
    const done = translateWireEvent({ ...base, type: "session.execution.succeeded", durable, data: { sessionID: "ses_1" } })
    expect(done.map((e) => e.type)).toEqual(["session.patched", "session.idle"])
  })

  test("a view moves the watermark to the turn the viewer saw, not to when it was recorded", () => {
    const viewed = translateWireEvent({ ...base, type: "session.viewed", durable, data: { sessionID: "ses_1", idle: 400 } })
    expect(viewed).toEqual([
      { type: "session.patched", properties: { sessionID: "ses_1", patch: { time: { viewed: 400 } } } },
    ])
  })

  test("archive and unarchive stamp the archive time from the event and move the update time", () => {
    const archived = translateWireEvent({ ...base, type: "session.archived", durable, data: { sessionID: "ses_1" } })
    expect(archived).toEqual([
      { type: "session.patched", properties: { sessionID: "ses_1", patch: { time: { archived: 1000, updated: 1000 } } } },
    ])
    const restored = translateWireEvent({ ...base, type: "session.unarchived", durable, data: { sessionID: "ses_1" } })
    expect(restored).toEqual([
      { type: "session.patched", properties: { sessionID: "ses_1", patch: { time: { archived: null, updated: 1000 } } } },
    ])
  })

  test("a user prompt entering the inbox becomes a user message with projected parts", () => {
    const events = translateWireEvent({
      ...base,
      type: "session.inbox.enqueued",
      durable,
      data: {
        sessionID: "ses_1",
        inboxID: "msg_u",
        item: { type: "user", delivery: "queue", payload: { text: "hi", files: [], metadata: { source: "chat" } } },
      },
    })
    expect(events[0]).toEqual({
      type: "message.updated",
      properties: { info: { id: "msg_u", sessionID: "ses_1", role: "user", time: { created: 1000 }, metadata: { source: "chat" }, pending: true } },
    })
    expect(events[1]).toMatchObject({
      type: "message.parts.replaced",
      properties: { messageID: "msg_u", parts: [{ id: partIds.userText("msg_u"), type: "text", text: "hi" }], whilePending: true },
    })
  })

  test("skills attached to a prompt entering the inbox reach the live user message", () => {
    const events = translateWireEvent({
      ...base,
      type: "session.inbox.enqueued",
      durable,
      data: {
        sessionID: "ses_1",
        inboxID: "msg_u",
        item: { type: "user", delivery: "steer", payload: { text: "Follow $demo", skills: [{ id: "demo", name: "Demo" }] } },
      },
    })
    expect(events[0]).toEqual({
      type: "message.updated",
      properties: { info: { id: "msg_u", sessionID: "ses_1", role: "user", time: { created: 1000 }, skills: [{ id: "demo", name: "Demo" }], pending: true, steer: true } },
    })
  })

  test("a synthetic item entering the inbox is pending until it is delivered", () => {
    const events = translateWireEvent({
      ...base,
      type: "session.inbox.enqueued",
      durable,
      data: {
        sessionID: "ses_1",
        inboxID: "msg_s",
        item: { type: "synthetic", delivery: "steer", payload: { text: "result" } },
      },
    })
    expect(events).toEqual([{
      type: "message.updated",
      properties: { info: { id: "msg_s", sessionID: "ses_1", role: "synthetic", time: { created: 1000 }, text: "result", pending: true } },
    }])
  })

  test("assistant steps use the request start time, then patch the message on completion", () => {
    const started = translateWireEvent({
      ...base,
      type: "session.step.started",
      durable,
      data: { sessionID: "ses_1", assistantMessageID: "msg_a", agent: "build", model: { id: "m", providerID: "p" }, started: 900 },
    })
    expect(started).toEqual([
      {
        type: "message.updated",
        properties: {
          info: { id: "msg_a", sessionID: "ses_1", role: "assistant", time: { created: 900 }, agent: "build", providerID: "p", modelID: "m" },
        },
      },
    ])
    const ended = translateWireEvent({
      ...base,
      type: "session.step.ended",
      durable,
      data: {
        sessionID: "ses_1",
        assistantMessageID: "msg_a",
        finish: "stop",
        cost: 0.1,
        tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
      },
    })
    expect(ended).toEqual([
      {
        type: "message.patched",
        properties: {
          sessionID: "ses_1",
          messageID: "msg_a",
          patch: { time: { completed: 1000 }, finish: "stop", cost: 0.1, tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } }, retry: null },
        },
      },
    ])
  })

  test("completed compaction events retain the model that wrote the summary", () => {
    const model = { providerID: "summary-provider", id: "summary-model" }
    const events = translateWireEvent({
      ...base, type: "session.compaction.ended", durable,
      data: { sessionID: "ses_1", reason: "auto", text: "Summary", model },
    })
    expect(events[0]).toMatchObject({ properties: { info: { role: "compaction", status: "completed", model } } })
    const legacy = translateWireEvent({
      ...base, type: "session.compaction.ended", durable,
      data: { sessionID: "ses_1", reason: "auto", text: "Summary" },
    })
    expect(legacy[0]).toMatchObject({ properties: { info: { role: "compaction", status: "completed", summary: "Summary" } } })
    expect(legacy[0]).not.toHaveProperty("properties.info.model")
  })

  test("text streams as a part, deltas, then a final snapshot", () => {
    const started = translateWireEvent({
      ...base,
      type: "session.text.started",
      durable,
      data: { sessionID: "ses_1", assistantMessageID: "msg_a", ordinal: 1 },
    })
    expect(started).toEqual([
      {
        type: "message.part.updated",
        properties: {
          sessionID: "ses_1",
          part: { id: "msg_a:text:1", sessionID: "ses_1", messageID: "msg_a", type: "text", text: "", time: { start: 1000 } },
        },
      },
    ])
    const delta = translateWireEvent({
      ...base,
      type: "session.text.delta",
      data: { sessionID: "ses_1", assistantMessageID: "msg_a", ordinal: 1, delta: "he" },
    })
    expect(delta).toEqual([
      { type: "message.part.delta", properties: { sessionID: "ses_1", messageID: "msg_a", partID: "msg_a:text:1", field: "text", delta: "he" } },
    ])
    expect(translateWireEvent({ ...base, type: "session.compaction.delta", data: { sessionID: "ses_1", text: "sum" } })).toEqual([
      { type: "message.compaction.delta", properties: { sessionID: "ses_1", delta: "sum" } },
    ])
    const ended = translateWireEvent({
      ...base,
      type: "session.text.ended",
      durable,
      data: { sessionID: "ses_1", assistantMessageID: "msg_a", ordinal: 1, text: "hello" },
    })
    expect(ended[0]).toMatchObject({ properties: { part: { id: "msg_a:text:1", text: "hello", time: { start: 1000, end: 1000 } } } })
  })

  test("tool transitions keep only a validated native exit, independently of output and metadata", () => {
    const call = { sessionID: "ses_1", assistantMessageID: "msg_a", id: "c", executed: true }
    const version = { ...durable, version: 2 } as const
    for (const exit of [7, 0, "7", null, 1.25, Infinity]) {
      const data = { ...call, native: { exit, other: "private" } }
      const success = translateWireEvent({ ...base, type: "session.tool.success", durable: version,
        data: { ...data, content: [{ type: "text", text: "exit 9" }], metadata: { exit: 2 } } })
      const failed = translateWireEvent({ ...base, type: "session.tool.failed", durable: version,
        data: { ...data, error: { type: "tool.failed", message: "failed" } } })
      for (const event of [success[0], failed[0]]) {
        if (event.type !== "message.tool.transition") throw new Error("Expected tool transition")
        const { transition } = event.properties
        expect("native" in transition ? transition.native : undefined).toEqual(exit === 7 || exit === 0 ? { exit } : undefined)
      }
    }
  })

  test("tool calls: pending while streaming input, running once called, then a success transition", () => {
    const pending = translateWireEvent({
      ...base,
      type: "session.tool.input.started",
      durable,
      data: { sessionID: "ses_1", assistantMessageID: "msg_a", id: "call_1", name: "bash" },
    })
    expect(pending[0]).toMatchObject({
      type: "message.part.updated",
      properties: { part: { id: "call_1", type: "tool", tool: "bash", callID: "call_1", state: { status: "pending", raw: "" } } },
    })
    const rawDelta = translateWireEvent({
      ...base,
      type: "session.tool.input.delta",
      data: { sessionID: "ses_1", assistantMessageID: "msg_a", id: "call_1", delta: '{"c' },
    })
    expect(rawDelta[0]).toMatchObject({ type: "message.part.delta", properties: { partID: "call_1", field: "raw", delta: '{"c' } })

    const called = translateWireEvent({
      ...base,
      type: "session.tool.called",
      durable,
      data: { sessionID: "ses_1", assistantMessageID: "msg_a", id: "call_1", input: { command: "ls" }, executed: true },
    })
    expect(called).toEqual([
      {
        type: "message.tool.transition",
        properties: {
          sessionID: "ses_1",
          messageID: "msg_a",
          partID: "call_1",
          transition: { kind: "called", input: { command: "ls" }, executed: true, start: 1000 },
        },
      },
    ])

    const success = translateWireEvent({
      ...base,
      type: "session.tool.success",
      durable: { ...durable, version: 2 },
      data: {
        sessionID: "ses_1",
        assistantMessageID: "msg_a",
        id: "call_1",
        content: [{ type: "text", text: "a" }, { type: "file", uri: "file:///x.png", mime: "image/png" }],
        metadata: { exit: 0 },
        executed: true,
      },
    })
    expect(success).toEqual([
      {
        type: "message.tool.transition",
        properties: {
          sessionID: "ses_1",
          messageID: "msg_a",
          partID: "call_1",
          transition: {
            kind: "success",
            output: "a",
            attachments: [{ id: "call_1:file:0", sessionID: "ses_1", messageID: "msg_a", type: "file", mime: "image/png", url: "file:///x.png" }],
            metadata: { exit: 0 },
            executed: true,
            end: 1000,
          },
        },
      },
    ])
  })

  test("permissions and forms keep their request payloads", () => {
    const asked = translateWireEvent({
      ...base,
      type: "permission.asked",
      data: { id: "per_1", sessionID: "ses_1", action: "bash", resources: ["rm"], metadata: { command: "rm -rf" } },
    })
    expect(asked).toEqual([{ type: "permission.asked", properties: { id: "per_1", sessionID: "ses_1", action: "bash", resources: ["rm"], metadata: { command: "rm -rf" } } }])
    const form = translateWireEvent({
      ...base,
      type: "form.created",
      data: { form: { id: "form_1", sessionID: "ses_1", title: "Pick", fields: [{ key: "a", type: "boolean" }] } },
    })
    expect(form[0]).toMatchObject({ type: "form.created", properties: { form: { id: "form_1" } } })
    const settled = translateWireEvent({ ...base, type: "form.cancelled", data: { id: "form_1", sessionID: "ses_1" } })
    // The two settle events collapse for the reducer but keep their
    // disposition: recovery must tell an answer from a cancellation.
    expect(settled).toEqual([{ type: "form.settled", properties: { sessionID: "ses_1", formID: "form_1", disposition: "cancelled" } }])
    const replied = translateWireEvent({ ...base, type: "form.replied", data: { id: "form_1", sessionID: "ses_1", answer: { a: true } } })
    expect(replied).toEqual([{ type: "form.settled", properties: { sessionID: "ses_1", formID: "form_1", disposition: "replied" } }])
  })

  test("catalog rebuilds name the list that has to be re-read", () => {
    const kinds: Array<[OpenCodeEvent, string]> = [
      [{ ...base, type: "config.updated", data: {} }, "config"],
      [{ ...base, type: "agent.updated", data: {} }, "agent"],
      [{ ...base, type: "command.updated", data: {} }, "command"],
      [{ ...base, type: "skill.updated", data: {} }, "skill"],
      [{ ...base, type: "plugin.updated", data: {} }, "plugin"],
      [{ ...base, type: "credential.updated", data: { integrationID: "openai", credentialID: "cred_1" } }, "credential"],
      [{ ...base, type: "credential.switched", data: { integrationID: "openai", credentialID: null } }, "credential"],
      [
        { ...base, type: "project.updated", data: { id: "proj", canonical: "/repo", time: { created: 1, updated: 1, active: 1 }, sandboxes: [] } },
        "project",
      ],
      [{ ...base, type: "websearch.updated", data: {} }, "websearch"],
    ]
    for (const [event, kind] of kinds) {
      expect(translateWireEvent(event)).toEqual([{ type: "catalog.updated", properties: { kind } }])
    }
  })

  test("the provider and model announcements re-read the model list", () => {
    // 2.0.8 replaced the `catalog.updated` storm with these two, which OpenCode
    // publishes only when the list they name actually changed.
    expect(translateWireEvent({ ...base, type: "provider.updated", data: {} })).toEqual([
      { type: "catalog.updated", properties: { kind: "provider" } },
    ])
    expect(translateWireEvent({ ...base, type: "model.updated", data: {} })).toEqual([
      { type: "catalog.updated", properties: { kind: "model" } },
    ])
  })

  test("a location shutdown asks the sync layer to revalidate that directory", () => {
    expect(translateWireEvent({ ...base, type: "location.shutdown", data: {} })).toEqual([
      { type: "location.shutdown", properties: {} },
    ])
  })

  test("skill activation appears in the transcript live", () => {
    expect(
      translateWireEvent({
        ...base,
        type: "session.skill.activated",
        durable,
        data: { sessionID: "ses_1", id: "skill_1", name: "research", text: "Researching" },
      }),
    ).toEqual([
      {
        type: "message.updated",
        properties: {
          info: {
            id: "msg_1",
            sessionID: "ses_1",
            role: "skill",
            time: { created: 1000 },
            skill: "skill_1",
            name: "research",
            text: "Researching",
          },
        },
      },
    ])
  })

  test("mcp status changes stay their own event", () => {
    expect(translateWireEvent({ ...base, type: "mcp.status.changed", data: { server: "filesystem" } }))
      .toEqual([{ type: "mcp.status.changed", properties: { server: "filesystem" } }])
  })

  test("integration status changes refresh the integration catalog", () => {
    expect(translateWireEvent({ ...base, type: "integration.updated", data: {} }))
      .toEqual([{ type: "catalog.updated", properties: { kind: "integration" } }])
  })

  test("events the sync layer does not model translate to nothing", () => {
    const ignored: OpenCodeEvent[] = [
      { ...base, type: "session.inbox.delivery.changed", durable, data: { sessionID: "ses_1", inboxID: "in_1", delivery: "queue" } },
      { ...base, type: "tui.toast.show", data: { message: "x", variant: "info" } },
      { ...base, type: "worktree.updated", data: { projectID: "proj" } },
    ]
    for (const event of ignored) expect(translateWireEvent(event)).toEqual([])
  })

  test("a watched file's change names the file", () => {
    expect(translateWireEvent({ ...base, type: "filesystem.changed", data: { file: "/repo/a.ts", event: "unlink" } }))
      .toEqual([{ type: "filesystem.changed", properties: { file: "/repo/a.ts" } }])
  })
})

describe("routing helpers", () => {
  test("routeWireEvent tags events with the wire location, else global", () => {
    const routed = routeWireEvent({ ...base, type: "session.idle", data: { sessionID: "ses_1" } })
    expect(routed).toEqual([{ directory: "/repo", event: { type: "session.idle", properties: { sessionID: "ses_1" } } }])
    const global = routeWireEvent({ id: "evt_2", type: "server.connected", data: {} })
    expect(global[0].directory).toBe("global")
  })

  test("session and message ids can be read off any translated event", () => {
    const [created] = translateWireEvent({
      ...base,
      type: "session.text.started",
      durable,
      data: { sessionID: "ses_1", assistantMessageID: "msg_a", ordinal: 0 },
    })
    expect(syncEventSessionID(created)).toBe("ses_1")
    expect(syncEventMessageID(created)).toBe("msg_a")
    expect(messageIdFromEvent("evt_abc")).toBe("msg_abc")
  })
})

describe("background jobs", () => {
  test("video additions and duration changes refresh the correct gallery", () => {
    const asset = { id: "a", key: "clip", sessionID: "ses_1", messageID: "m", type: "video" as const,
      source: "generated" as const, mime: "video/mp4", time: { created: 1, updated: 2 } }
    for (const type of ["session.asset.added", "session.asset.updated"] as const) {
      expect(translateWireEvent({ ...base, type, data: { sessionID: "ses_1", asset } })).toEqual([
        { type: "session.images.changed", properties: { sessionID: "ses_1" } },
      ])
    }
  })

  test("media jobs report their status and ignore unrelated job kinds", () => {
    const image = { kind: "image" as const, id: "image_1", sessionID: "ses_1", status: "running" as const, title: "dot", path: "/tmp/image_1", model: "fake/pic", time: { started: Date.now() } }
    expect(translateWireEvent({ ...base, type: "experimental.job.updated", data: { info: image } })).toEqual([
      { type: "media.job.updated", properties: { id: "image_1", sessionID: "ses_1", job: { kind: "image", id: "image_1", sessionID: "ses_1", path: "/tmp/image_1", model: "fake/pic", startedAt: image.time.started } } },
    ])
    expect(translateWireEvent({ ...base, type: "experimental.job.updated", data: { info: { ...image, status: "cancelled" } } })).toEqual([
      { type: "media.job.updated", properties: { id: "image_1", sessionID: "ses_1", job: null } },
    ])
    const video = { kind: "video" as const, id: "video_1", sessionID: "ses_1", status: "running" as const, time: image.time, path: "preview.mp4" }
    expect(translateWireEvent({ ...base, type: "experimental.job.updated", data: { info: video } })[0]).toMatchObject({
      type: "media.job.updated", properties: { job: { kind: "video", path: "preview.mp4" } },
    })
    // A running record without its file, or a status OpenCode does not send, ends nothing.
    expect(translateWireEvent({ ...base, type: "experimental.job.updated", data: { info: { ...image, path: "" } } })).toEqual([])
    expect(translateWireEvent({ ...base, type: "experimental.job.updated", data: { info: { ...image, status: "paused" } } } as never)).toEqual([])
    expect(translateWireEvent({ ...base, type: "experimental.job.updated", data: { info: { kind: "shell", id: "sh_1", sessionID: "ses_1", status: "running", title: "x", shellID: "sh_1", command: "x", time: { started: 1 } } } })).toEqual([])
  })
})

describe("shell commands", () => {
  const info = {
    id: "sh_1",
    status: "running" as const,
    command: "sleep 300",
    cwd: "/repo",
    shell: "/bin/zsh",
    file: "/tmp/sh_1.out",
    metadata: { sessionID: "ses_1" },
    time: { started: 1000 },
  }

  test("a command started for a session is reported with its session", () => {
    expect(translateWireEvent({ ...base, type: "shell.created", data: { info } })).toEqual([
      {
        type: "shell.started",
        properties: { shell: { id: "sh_1", sessionID: "ses_1", command: "sleep 300", file: "/tmp/sh_1.out", startedAt: 1000 } },
      },
    ])
  })

  test("a command that belongs to no session is not reported", () => {
    expect(translateWireEvent({ ...base, type: "shell.created", data: { info: { ...info, metadata: {} } } })).toEqual([])
  })

  test("exit and removal both end the command, saying how and when", () => {
    expect(translateWireEvent({ ...base, type: "shell.exited", data: { id: "sh_1", exit: 0, status: "exited" } })).toEqual([
      { type: "shell.ended", properties: { shellID: "sh_1", end: { kind: "exited", status: "exited", exit: 0 }, endedAt: 1000 } },
    ])
    expect(translateWireEvent({ ...base, type: "shell.exited", data: { id: "sh_1", status: "timeout" } })).toEqual([
      { type: "shell.ended", properties: { shellID: "sh_1", end: { kind: "exited", status: "timeout" }, endedAt: 1000 } },
    ])
    expect(translateWireEvent({ ...base, type: "shell.deleted", data: { id: "sh_1" } })).toEqual([
      { type: "shell.ended", properties: { shellID: "sh_1", end: { kind: "removed" }, endedAt: 1000 } },
    ])
  })

  test("a live synthetic message keeps its metadata, like the persisted one", () => {
    const [event] = translateWireEvent({
      ...base,
      type: "session.synthetic",
      durable,
      data: { sessionID: "ses_1", text: "Continue", description: "Continuing after restart", metadata: { notice: "restart" } },
    })
    expect(event.type === "message.updated" ? event.properties.info : undefined).toMatchObject({
      role: "synthetic",
      metadata: { notice: "restart" },
    })
  })

  test("a live instruction update carries the sources OpenCode stores with it", () => {
    const [event] = translateWireEvent({
      ...base,
      type: "session.instructions.updated",
      durable: { ...durable, version: 2 as const },
      data: { sessionID: "ses_1", text: "The environment you are running in is now:", delta: { "core/environment": "h1", "core/date": "h2" } },
    })
    expect(event.type === "message.updated" ? event.properties.info : undefined).toMatchObject({
      role: "system",
      metadata: { notice: "instructions", instructionSources: ["core/environment", "core/date"] },
    })
  })
})
