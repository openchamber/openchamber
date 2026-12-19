import { describe, expect, test } from "bun:test";
import { hasMcpAppViews, mcpAppViews } from "@/lib/opencode/mcp-apps";

const app = { server: "maps", resourceUri: "ui://maps/view", content: [{ type: "text", text: "ok" }, null], structuredContent: { a: 1 }, meta: { b: 2 } };
const part = (tool, state) => ({ id: "p", type: "tool", sessionID: "s", messageID: "m", callID: "c", tool, state });
const done = (metadata, input = {}) => ({ status: "completed", input, output: "", metadata, time: { start: 1, end: 2 } });

describe("mcpAppViews", () => {
  test("a call's own view", () => expect(mcpAppViews(part("maps_show", done({ mcpApp: app }, { q: "x" })))));
  test("no metadata", () => expect(mcpAppViews(part("maps_show", done(undefined)))));
  test("pending", () => expect(hasMcpAppViews(part("maps_show", { status: "pending", input: {}, raw: "" }))));
  test("running has none of its own", () => expect(mcpAppViews(part("maps_show", { status: "running", input: {}, metadata: { mcpApp: app }, time: { start: 1 } }))));
  test("a resource that is no ui page", () => expect(mcpAppViews(part("maps_show", done({ mcpApp: { ...app, resourceUri: "https://x" } })))));
  test("a script's calls", () => expect(mcpAppViews(part("execute", done({ toolCalls: [
    { tool: "maps.show", status: "completed", input: { q: 1 }, metadata: { mcpApp: app } },
    { tool: "maps.show", status: "error", metadata: { mcpApp: app } },
    "broken",
    { status: "completed", metadata: { mcpApp: app } },
  ] })))));
  test("a script with a broken list", () => expect(mcpAppViews(part("execute", done({ toolCalls: 4 })))));
});
