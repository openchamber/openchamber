import { describe, expect, test } from "bun:test"
import type { ConfigEntry, SessionInfo, SessionMessageAssistant, SessionMessageInfo } from "@opencode/client"

import { partIds, type ConfigDocument } from "./model"
import {
  configModelIdentifier,
  findIntegrationPolicy,
  isIntegrationDenied,
  mergeConfigDocuments,
  projectAgent,
  projectAssistantContent,
  withSessionMetadata,
  projectMessage,
  projectSession,
  projectToolPart,
  projectUserParts,
  readIntegrationPolicies,
  readProviderPolicyConfig,
} from "./projection"

const sessionInfo: SessionInfo = {
  id: "ses_1",
  projectID: "proj_1",
  cost: 0.5,
  tokens: { input: 10, output: 20, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 100, updated: 200 },
  title: "Hello",
  location: { directory: "/repo/app" },
  metadata: { pinned: true },
}

describe("projectSession", () => {
  test("lifts location onto the session and keeps optional fields absent", () => {
    const session = projectSession(sessionInfo)
    expect(session.directory).toBe("/repo/app")
    expect(session.title).toBe("Hello")
    expect(session.metadata).toEqual({ pinned: true })
    expect("parentID" in session).toBe(false)
    expect("agent" in session).toBe(false)
  })

  test("a workflow agent nests under the session that ran it, which OpenCode does not know as its parent", () => {
    const metadata = { openchamber: { kind: "workflow-agent", parentID: "ses_parent" } }
    expect(projectSession({ ...sessionInfo, metadata }).parentID).toBe("ses_parent")
    expect(projectSession({ ...sessionInfo, parentID: "ses_opencode", metadata }).parentID).toBe("ses_opencode")
    expect("parentID" in projectSession({ ...sessionInfo, metadata: { openchamber: { parentID: "ses_parent" } } })).toBe(false)
  })

  test("a session an agent runs for its own work nests under that agent's session until the user takes it over", () => {
    const link = { openchamber: { kind: "operator-child", parentID: "ses_operator", work: { state: "open" } } }
    const child = projectSession({ ...sessionInfo, metadata: link })
    expect(child.parentID).toBe("ses_operator")

    const takenOver = withSessionMetadata(child, { openchamber: { work: { state: "open" } } })
    expect("parentID" in takenOver).toBe(false)
    expect(withSessionMetadata(takenOver, link).parentID).toBe("ses_operator")
  })

  test("a metadata change never moves a subagent away from its OpenCode parent", () => {
    const subagent = projectSession({ ...sessionInfo, parentID: "ses_opencode" })
    const relinked = withSessionMetadata(subagent, { openchamber: { kind: "operator-child", parentID: "ses_other" } })
    expect(relinked.parentID).toBe("ses_opencode")
    expect(withSessionMetadata(subagent, {}).parentID).toBe("ses_opencode")
  })

  test("an untitled session gets an empty title rather than undefined", () => {
    const session = projectSession({ ...sessionInfo, title: undefined })
    expect(session.title).toBe("")
  })
})

const assistant: SessionMessageAssistant = {
  id: "msg_a",
  type: "assistant",
  time: { created: 1000, completed: 1500 },
  agent: "build",
  model: { id: "gpt-5.6-luna", providerID: "openai" },
  finish: "stop",
  cost: 0.01,
  tokens: { input: 1, output: 2, reasoning: 0, cache: { read: 0, write: 0 } },
  content: [
    { type: "reasoning", text: "thinking", time: { created: 1001, completed: 1002 } },
    { type: "text", text: "first" },
    {
      type: "tool",
      id: "call_1",
      name: "bash",
      executed: true,
      time: { created: 1003, ran: 1004, completed: 1005 },
      state: {
        status: "completed",
        input: { command: "ls" },
        content: [
          { type: "text", text: "a\nb" },
          { type: "file", uri: "file:///tmp/out.png", mime: "image/png", name: "out.png" },
        ],
        metadata: { exit: 0 },
      },
    },
    { type: "text", text: "second" },
  ],
}

describe("projectMessage (assistant)", () => {
  test("flattens the model ref and maps content to ordered parts with deterministic ids", () => {
    const { message, parts } = projectMessage(assistant, "ses_1")
    expect(message.role).toBe("assistant")
    if (message.role !== "assistant") throw new Error("expected assistant")
    expect(message.providerID).toBe("openai")
    expect(message.modelID).toBe("gpt-5.6-luna")
    expect(message.time.completed).toBe(1500)
    expect(parts.map((part) => part.id)).toEqual([
      partIds.reasoning("msg_a", 0),
      partIds.text("msg_a", 0),
      "call_1",
      partIds.text("msg_a", 1),
    ])
    expect(parts.every((part) => part.sessionID === "ses_1" && part.messageID === "msg_a")).toBe(true)
  })

  test("tool content becomes output text plus file attachments", () => {
    const { parts } = projectMessage(assistant, "ses_1")
    const tool = parts[2]
    if (tool.type !== "tool") throw new Error("expected tool part")
    expect(tool.tool).toBe("bash")
    expect(tool.callID).toBe("call_1")
    expect(tool.executed).toBe(true)
    if (tool.state.status !== "completed") throw new Error("expected completed")
    expect(tool.state.output).toBe("a\nb")
    expect(tool.state.time).toEqual({ start: 1004, end: 1005 })
    expect(tool.state.attachments).toEqual([
      {
        id: "call_1:file:0",
        sessionID: "ses_1",
        messageID: "msg_a",
        type: "file",
        mime: "image/png",
        filename: "out.png",
        url: "file:///tmp/out.png",
      },
    ])
    expect(tool.state.metadata).toEqual({ exit: 0 })
  })

  test("text parts of a completed message carry an end time, streaming ones do not", () => {
    const done = projectAssistantContent([{ type: "text", text: "x" }], {
      sessionID: "s",
      messageID: "m",
      created: 1,
      completed: 2,
    })
    const live = projectAssistantContent([{ type: "text", text: "x" }], { sessionID: "s", messageID: "m", created: 1 })
    expect(done[0].type === "text" && done[0].time).toEqual({ start: 1, end: 2 })
    expect(live[0].type === "text" && live[0].time).toEqual({ start: 1 })
  })

  test("text followed by a tool is sealed while the message is still open", () => {
    const toolItem = assistant.content.find((item) => item.type === "tool")
    if (!toolItem) throw new Error("fixture has a tool item")
    const parts = projectAssistantContent(
      [{ type: "text", text: "Which one?" }, toolItem, { type: "text", text: "still streaming" }],
      { sessionID: "s", messageID: "m", created: 1 },
    )
    expect(parts[0].type === "text" && parts[0].time).toEqual({ start: 1, end: 1 })
    const trailing = parts[parts.length - 1]
    expect(trailing.type === "text" && trailing.time).toEqual({ start: 1 })
  })
})

describe("projectToolPart", () => {
  const owner = { sessionID: "ses_1", messageID: "msg_a" }

  test("streaming input becomes a pending state with the raw argument text", () => {
    const part = projectToolPart(
      { type: "tool", id: "c", name: "edit", time: { created: 5 }, state: { status: "streaming", input: '{"pa' } },
      owner,
    )
    expect(part.state).toEqual({ status: "pending", input: {}, raw: '{"pa' })
  })

  test("keeps the original tool and only a validated native exit from history", () => {
    for (const exit of [0, 3, "3", null, 1.2, NaN]) {
      const part = projectToolPart({
        type: "tool", id: "c", name: "provider.shell:2", time: { created: 1 }, executed: true,
        native: { exit, other: "private" },
        state: { status: "completed", input: { command: "test" }, content: [{ type: "text", text: "exit 9" }] },
      }, owner)
      expect(part.tool).toBe("provider.shell:2")
      expect(part.native).toEqual(exit === 0 || exit === 3 ? { exit } : undefined)
      expect(part.state.status).toBe("completed")
    }
  })

  test("running state uses the run timestamp as start", () => {
    const part = projectToolPart(
      {
        type: "tool",
        id: "c",
        name: "edit",
        time: { created: 5, ran: 7 },
        state: { status: "running", input: { path: "a" }, metadata: { title: "Editing" } },
      },
      owner,
    )
    expect(part.state).toEqual({ status: "running", input: { path: "a" }, metadata: { title: "Editing" }, time: { start: 7 } })
  })

  test("error state renders the structured error as text and keeps partial output", () => {
    const part = projectToolPart(
      {
        type: "tool",
        id: "c",
        name: "bash",
        time: { created: 5, ran: 6, completed: 9 },
        state: {
          status: "error",
          input: { command: "false" },
          error: { type: "tool.failed", message: "exit 1" },
          content: [{ type: "text", text: "partial" }],
        },
      },
      owner,
    )
    expect(part.state).toEqual({
      status: "error",
      input: { command: "false" },
      error: "exit 1",
      errorType: "tool.failed",
      output: "partial",
      time: { start: 6, end: 9 },
    })
  })
})

describe("projectUserParts", () => {
  test("text, files, and agent mentions become parts in that order", () => {
    const parts = projectUserParts(
      {
        text: "hi @explore @Review",
        files: [
          { data: "QUJD", mime: "text/plain", source: { type: "inline" }, name: "a.txt" },
          { data: "", mime: "image/png", source: { type: "uri", uri: "file:///x.png" } },
        ],
        agents: [{ name: "explore" }, { name: "review", mention: { text: "@Review", start: 12, end: 19 } }],
      },
      { sessionID: "ses_1", messageID: "msg_u", created: 10 },
    )
    expect(parts.map((part) => part.type)).toEqual(["text", "file", "file", "agent", "agent"])
    expect(parts[0].id).toBe(partIds.userText("msg_u"))
    expect(parts[1]).toMatchObject({ url: "data:text/plain;base64,QUJD", filename: "a.txt" })
    expect(parts[2]).toMatchObject({ url: "file:///x.png" })
    expect(parts[3]).toMatchObject({ type: "agent", name: "explore" })
    expect(parts[4]).toMatchObject({ type: "agent", name: "review", source: { value: "@Review", start: 12, end: 19 } })
  })

  test("an empty prompt text produces no text part", () => {
    const parts = projectUserParts({ text: "" }, { sessionID: "s", messageID: "m", created: 1 })
    expect(parts).toEqual([])
  })

  test("inline prompt images keep their bytes without putting base64 in history", async () => {
    for (const source of [
      { type: "inline" },
      { type: "uri", uri: "data:application/octet-stream;BASE64,AQID" },
    ] as const) {
      const [image] = projectUserParts({
        text: "",
        files: [{ name: "shot.png", mime: "image/png", data: "AQID", source }],
      }, { sessionID: "s", messageID: "m", created: 1 })
      expect(image).toMatchObject({ url: `inline-image:${partIds.userFile("m", 0)}` })
      if (image.type !== "file" || !image.inlineImage) throw new Error("Missing image Blob")
      expect([...new Uint8Array(await image.inlineImage.arrayBuffer())]).toEqual([1, 2, 3])
    }
  })

  test("inline images keep a short final chunk and never expose a partially decoded file", async () => {
    const prefix = "AP+A".repeat(16384)
    const data = [prefix + " /w\n", prefix + "AQ=", prefix + "!!"]
    const [image, truncated, corrupt] = projectUserParts({
      text: "",
      files: data.map((value) => ({ name: "shot.png", mime: "image/png", data: value, source: { type: "inline" } })),
    }, { sessionID: "s", messageID: "m", created: 1 })
    if (image.type !== "file" || !image.inlineImage) throw new Error("Missing image Blob")
    expect(image.inlineImage.size).toBe(49153)
    expect([...new Uint8Array(await image.inlineImage.slice(-4).arrayBuffer())]).toEqual([0, 255, 128, 255])
    expect(truncated).toMatchObject({ url: `data:image/png;base64,${data[1]}` })
    expect(corrupt).toMatchObject({ url: `data:image/png;base64,${data[2]}` })
  })

  test("skills attached to a stored prompt stay on the message without their text", () => {
    const attached = projectMessage({
      id: "msg_u", type: "user", time: { created: 1 }, text: "Follow $demo",
      skills: [{ id: "demo", name: "Demo", text: "<skill_content>…</skill_content>" }],
    }, "ses_1")
    expect(attached.message).toEqual({ id: "msg_u", sessionID: "ses_1", role: "user", time: { created: 1 }, skills: [{ id: "demo", name: "Demo" }] })
    const plain = projectMessage({ id: "msg_p", type: "user", time: { created: 2 }, text: "hi" }, "ses_1")
    expect(plain.message).not.toHaveProperty("skills")
  })
})

describe("projectMessage (other roles)", () => {
  test("completed compactions retain the summarizing model, independently of the session model", () => {
    const model = { providerID: "summary-provider", id: "summary-model" }
    const entry = projectMessage({
      id: "compact", type: "compaction", time: { created: 1 }, status: "completed",
      reason: "auto", summary: "Summary", model,
    }, "ses_1")
    expect(entry.message).toMatchObject({ role: "compaction", model })
    const legacy = projectMessage({
      id: "old", type: "compaction", time: { created: 1 }, status: "completed",
      reason: "auto", summary: "Summary",
    }, "ses_1")
    expect(legacy.message).toMatchObject({ role: "compaction", summary: "Summary" })
    expect(legacy.message).not.toHaveProperty("model")
  })

  test("every non-conversation message projects with its role and no parts", () => {
    const items: SessionMessageInfo[] = [
      { id: "1", type: "synthetic", time: { created: 1 }, text: "ctx" },
      { id: "2", type: "system", time: { created: 2 }, text: "sys", description: "d" },
      { id: "3", type: "skill", time: { created: 3 }, skill: "sk", name: "Skill", text: "t" },
      { id: "4", type: "shell", time: { created: 4 }, shellID: "sh", command: "ls", status: "exited", exit: 0 },
      { id: "5", type: "compaction", time: { created: 5 }, status: "running", reason: "auto", summary: "" },
      {
        id: "6",
        type: "compaction",
        time: { created: 6 },
        status: "failed",
        reason: "manual",
        error: { type: "x", message: "boom" },
      },
      { id: "7", type: "agent-switched", time: { created: 7 }, agent: "plan", previous: "build" },
      { id: "8", type: "model-switched", time: { created: 8 }, model: { id: "m", providerID: "p" } },
      {
        id: "9",
        type: "location-switched",
        time: { created: 9 },
        location: { directory: "/b" },
        previous: { location: { directory: "/a" } },
      },
    ]
    const projected = items.map((item) => projectMessage(item, "ses_1"))
    expect(projected.map((entry) => entry.message.role)).toEqual([
      "synthetic",
      "system",
      "skill",
      "shell",
      "compaction",
      "compaction",
      "agent-switched",
      "model-switched",
      "location-switched",
    ])
    expect(projected.every((entry) => entry.parts.length === 0)).toBe(true)
    expect(projected[5].message).toMatchObject({ status: "failed", summary: "", error: { message: "boom" } })
    expect(projected[8].message).toMatchObject({ directory: "/b", previous: "/a" })
  })

  test("an idle record keeps the error of a failed turn", () => {
    const failed = projectMessage(
      { id: "1", type: "idle", time: { created: 1 }, outcome: "failed", error: { type: "provider", message: "quota" } },
      "ses_1",
    )
    expect(failed.message).toMatchObject({ role: "idle", outcome: "failed", error: { type: "provider", message: "quota" } })
    const succeeded = projectMessage({ id: "2", type: "idle", time: { created: 2 }, outcome: "succeeded" }, "ses_1")
    expect("error" in succeeded.message).toBe(false)
  })
})

describe("mergeConfigDocuments", () => {
  test("later documents win per key and record keys merge by name", () => {
    const entries: ConfigEntry[] = [
      {
        type: "document",
        path: "/home/u/.config/opencode/opencode.json",
        info: { model: "openai/a", agents: { build: { description: "global build" }, review: {} } },
      },
      { type: "directory", path: "/repo/.opencode" } as ConfigEntry,
      {
        type: "document",
        path: "/repo/opencode.json",
        info: { model: "openai/b", agents: { build: { description: "project build" } } },
      },
    ]
    const config = mergeConfigDocuments(entries)
    expect(config.model).toBe("openai/b")
    expect(config.agents).toEqual({ build: { description: "project build" }, review: {} })
  })

  test("no documents yields an empty config", () => {
    expect(mergeConfigDocuments([])).toEqual({})
  })
})

describe("configModelIdentifier", () => {
  test("keeps the identifier spelling of both served forms", () => {
    expect(configModelIdentifier("openai/gpt-5.5")).toBe("openai/gpt-5.5")
    expect(configModelIdentifier("openai/gpt-5.5#xhigh")).toBe("openai/gpt-5.5#xhigh")
    expect(configModelIdentifier({ providerID: "openai", model: "gpt-5.5" })).toBe("openai/gpt-5.5")
    expect(configModelIdentifier({ providerID: "openai", model: "gpt-5.5", variant: "xhigh" })).toBe("openai/gpt-5.5#xhigh")
  })

  test("rejects malformed or incomplete selections", () => {
    expect(configModelIdentifier(undefined)).toBeUndefined()
    expect(configModelIdentifier("gpt-5.5")).toBeUndefined()
    expect(configModelIdentifier({ providerID: "", model: "gpt-5.5" })).toBeUndefined()
    expect(configModelIdentifier({ providerID: "openai", model: "" })).toBeUndefined()
  })
})

describe("provider policy config", () => {
  test("keeps the deciding file for each provider across config layers and policy lists", () => {
    const user = "/home/u/.config/opencode/opencode.jsonc"
    const project = "/repo/opencode.jsonc"
    const config = readProviderPolicyConfig([
      { type: "directory", path: "/repo/.opencode" },
      { type: "document", path: user, info: {
        providers: { gateway: { name: "Team Gateway" }, hosted: {}, local: {} },
        experimental: { policies: [{ action: "provider.use", resource: "*", effect: "deny" }] },
        policies: [
          { action: "provider.use", resource: "host?d", effect: "allow" },
          { action: "integration.use", resource: "hosted", effect: "deny" },
          { action: "tool.use", resource: "shell:*", effect: "deny" },
        ],
      } },
      { type: "document", path: project, info: {
        providers: { local: { name: "Local Gateway" }, gateway: {} },
        policies: [{ action: "provider.use", resource: "gateway", effect: "allow" }],
      } },
    ])

    expect(config.configuredProviders.get("gateway")).toBe("Team Gateway")
    expect(config.configuredProviders.get("local")).toBe("Local Gateway")
    expect(findIntegrationPolicy(config.policies, "gateway")).toEqual({ resource: "*", effect: "deny", path: user })
    expect(findIntegrationPolicy(config.policies, "hosted")).toEqual({ resource: "host?d", effect: "allow", path: user })
  })

  test("uses the OpenCode host's Windows matching for mixed-case provider IDs", () => {
    const policies: ConfigDocument["info"]["policies"] = [{ action: "provider.use", resource: "Studio-*", effect: "deny" }]
    const windows = readProviderPolicyConfig([{ type: "document", path: "C:\\repo\\opencode.jsonc", info: { policies } }])
    const linux = readProviderPolicyConfig([{ type: "document", path: "/repo/opencode.jsonc", info: { policies } }])
    expect(findIntegrationPolicy(windows.policies, "studio-gateway", windows.ignoreResourceCase)?.effect).toBe("deny")
    expect(findIntegrationPolicy(linux.policies, "studio-gateway", linux.ignoreResourceCase)).toBeNull()
  })
})

describe("integration policies", () => {
  const doc = (path: string, experimental?: ConfigDocument["info"]["experimental"]): ConfigEntry =>
    ({ type: "document", path, info: experimental ? { experimental } : {} })

  test("blocks a server or skill a deny names, with wildcards, and ignores other actions", () => {
    const policies = readIntegrationPolicies([
      doc("/repo/opencode.json", { policies: [
        { action: "integration.use", resource: "mcp:github*", effect: "deny" },
        { action: "integration.use", resource: "skill:deploy", effect: "deny" },
        { action: "tool.use", resource: "mcp:linear", effect: "deny" },
      ] }),
    ])
    expect(isIntegrationDenied(policies, "mcp:github-enterprise")).toBe(true)
    expect(isIntegrationDenied(policies, "skill:deploy")).toBe(true)
    expect(findIntegrationPolicy(policies, "skill:deploy")).toEqual({ resource: "skill:deploy", effect: "deny", path: "/repo/opencode.json" })
    expect(isIntegrationDenied(policies, "skill:deploy-docs")).toBe(false)
    expect(isIntegrationDenied(policies, "mcp:linear")).toBe(false)
  })

  test("decides like OpenCode: documents reversed, the last matching statement wins", () => {
    // OpenCode reverses the documents, so the first one (the user's global
    // config) has the final say over a repository's.
    const policies = readIntegrationPolicies([
      doc("/home/u/.config/opencode/opencode.json", { policies: [{ action: "integration.use", resource: "mcp:*", effect: "deny" }] }),
      doc("/repo/opencode.json", { policies: [{ action: "integration.use", resource: "mcp:docs", effect: "allow" }] }),
    ])
    expect(isIntegrationDenied(policies, "mcp:docs")).toBe(true)
    expect(isIntegrationDenied(readIntegrationPolicies([
      doc("/repo/opencode.json", { policies: [
        { action: "integration.use", resource: "mcp:*", effect: "deny" },
        { action: "integration.use", resource: "mcp:docs", effect: "allow" },
      ] }),
    ]), "mcp:docs")).toBe(false)
    expect(isIntegrationDenied([], "mcp:docs")).toBe(false)
  })

  test("reads top-level policies, where OpenCode 2.0.29 serves them", () => {
    const policies = readIntegrationPolicies([
      { type: "document", path: "/repo/opencode.json", info: { policies: [{ action: "integration.use", resource: "mcp:github", effect: "deny" }] } },
    ])
    expect(isIntegrationDenied(policies, "mcp:github")).toBe(true)
  })

  test("reads the skill.use and mcp.use statements OpenCode decodes the legacy prefix into", () => {
    // OpenCode 2.2.3+ serves `integration.use` `skill:<id>` as `skill.use` `<id>`.
    const policies = readIntegrationPolicies([
      { type: "document", path: "/repo/opencode.json", info: { policies: [
        { action: "skill.use", resource: "gemini-imagen", effect: "deny" },
        { action: "mcp.use", resource: "github*", effect: "deny" },
        { action: "skill.use", resource: "review", effect: "allow" },
      ] } },
    ])
    expect(findIntegrationPolicy(policies, "skill:gemini-imagen")).toEqual({ resource: "skill:gemini-imagen", effect: "deny", path: "/repo/opencode.json" })
    expect(isIntegrationDenied(policies, "mcp:github-enterprise")).toBe(true)
    expect(isIntegrationDenied(policies, "skill:review")).toBe(false)
    expect(isIntegrationDenied(policies, "skill:deploy")).toBe(false)
  })

  test("ignores an integration.use statement without an mcp:, skill: or plugin: prefix, which decides providers and accounts", () => {
    const policies = readIntegrationPolicies([
      { type: "document", path: "/repo/opencode.json", info: { policies: [{ action: "integration.use", resource: "*", effect: "deny" }] } },
    ])
    expect(policies).toEqual([])
    expect(isIntegrationDenied(policies, "skill:deploy")).toBe(false)
  })

  test("reads plugin statements in both spellings", () => {
    const policies = readIntegrationPolicies([
      { type: "document", path: "/repo/opencode.json", info: { policies: [
        { action: "plugin.use", resource: "leakshield", effect: "deny" },
        { action: "integration.use", resource: "plugin:other", effect: "allow" },
      ] } },
    ])
    expect(isIntegrationDenied(policies, "plugin:leakshield")).toBe(true)
    expect(findIntegrationPolicy(policies, "plugin:other")).toEqual({ resource: "plugin:other", effect: "allow", path: "/repo/opencode.json" })
  })
})

describe("projectAgent", () => {
  test("keys the agent by its wire id and keeps the wire name for display", () => {
    const agent = projectAgent({
      id: "build",
      name: "Build",
      mode: "primary",
      hidden: false,
      request: { settings: {}, headers: {}, body: {} },
      permissions: [],
    })
    // Prompts and session switches send `name`; the server expects the id there.
    expect(agent.name).toBe("build")
    expect(agent.displayName).toBe("Build")
    expect(agent.id).toBe("build")
  })
})
