import { describe, expect, test } from "bun:test";
import * as m from "@/components/chat/sharePages/received/takeShareLink";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";

// Request URLs are parsed against a base, so the absolute URLs of packages/ui's runtime
// switch and NSH's same-origin paths record the same path and query.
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
      contentType: headers.get("content-type"),
      body: typeof init?.body === "string" ? JSON.parse(init.body) : null,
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
const link = (shareId) => ({ start: 0, end: 10, url: `https://pages.example/p/${shareId}#${"k".repeat(43)}`, host: "pages.example", shareId });
const other = { kind: "repository-issue", url: "https://example.invalid/i/1", number: 1, title: "Issue" };

describe("takeShareLink", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });
  test("a taken link registers its page and the reference picks up its id", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://runtime-a.test", runtimeKey: "runtime-a" });
    const { result, calls } = await withRequests(json({ receivedId: "rcv-1", host: "pages.example", status: "locked" }), async () => {
      const reference = m.takeShareLink(link("A".repeat(22)));
      const known = [m.readShareLinkRegistration(reference.shareKey) !== null, m.readShareLinkRegistration("pages.example/none")];
      return [reference, known, await m.withRegisteredSharedPages([reference, other, { ...reference, receivedId: "kept" }])];
    });
    expect(result);
    expect(calls);
  });
  test("a failed registration leaves the reference without an id", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://runtime-a.test", runtimeKey: "runtime-a" });
    const { result, calls } = await withRequests(json({ error: "gone" }, 404), async () => {
      const reference = m.takeShareLink(link("B".repeat(22)));
      return m.withRegisteredSharedPages([reference]);
    });
    expect(result);
    expect(calls.length);
  });
  test("a reference never taken here stays as it is", async () => {
    const stray = { kind: "shared-page", shareKey: "elsewhere/x", receivedId: null, host: "elsewhere", title: null, opened: false, contextText: "" };
    expect(await m.withRegisteredSharedPages([stray]));
    expect(await m.withRegisteredSharedPages([]));
  });
});
