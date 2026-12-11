import { describe, expect, test } from "bun:test";
import * as magic from "@/lib/magicPrompts";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";

// The React test parses each request URL without a base. packages/ui's runtime switch
// makes them absolute; NSH's sends same-origin paths, which the host fetch carries over
// the Routes bridge. These cases parse against a base, so both record the same path,
// query and headers.
const BASE = "http://route.invalid";

const withRequests = async (respond, run) => {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input), BASE);
    if (url.pathname === "/auth/url-token") {
      return new Response(JSON.stringify({ token: "test-url-token", expiresAt: 4102444800000 }), { status: 200, headers: { "Content-Type": "application/json" } });
    }
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    calls.push({
      path: url.pathname,
      query: [...url.searchParams.entries()],
      method: (init?.method ?? "GET").toUpperCase(),
      directoryHeader: headers.get("x-opencode-directory"),
    });
    return respond();
  };
  try {
    const result = await run().then((value) => ({ value }), (error) => ({ error: error instanceof Error ? error.message : String(error) }));
    return { result, calls };
  } finally {
    globalThis.fetch = original;
  }
};

const json = (body, status = 200) => () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("lib/magicPrompts requests", () => {
  test("exports", () => {
    expect(Object.keys(magic).sort());
  });

  test("a directory's prompts are read as sessionDirectory, without the directory header", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://runtime-a.test", runtimeKey: "runtime-a" });
    const { result, calls } = await withRequests(json({ version: 1, overrides: { "plan.todo.visible": "Project: {{todo_text}}" } }), async () => {
      const prompts = await magic.loadMagicPrompts("/spaces/space-1/repo");
      return [prompts.render("plan.todo.visible", { todo_text: "ship it" }), prompts.render("plan.improve.visible", { plan_title: "X" }).includes("X")];
    });
    expect(result);
    expect(calls);
  });

  test("without a directory there is no query", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://runtime-a.test", runtimeKey: "runtime-a" });
    const { result, calls } = await withRequests(json({ version: 1, overrides: {} }), async () => Object.keys(await magic.fetchMagicPromptOverrides(null)));
    expect(result);
    expect(calls);
  });

  test("a failed or malformed read rejects", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://runtime-a.test", runtimeKey: "runtime-a" });
    const failed = await withRequests(json({ error: "Magic prompts in /work/repo/.openchamber/project.json cannot be read", code: "project_prompts_invalid" }, 409), () => magic.loadMagicPrompts("/work/repo"));
    expect([failed.result.error, failed.calls.length]);
    const malformed = await withRequests(json({ version: 1, overrides: { "plan.todo.visible": 5 } }), () => magic.loadMagicPrompts("/work/repo"));
    expect(["error" in malformed.result, malformed.calls.length]);
  });
});
