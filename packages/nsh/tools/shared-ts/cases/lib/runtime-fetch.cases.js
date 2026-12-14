import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";
import * as m from "@/lib/runtime-fetch";

// packages/ui's runtime switch makes a server path absolute, NSH's keeps it
// same-origin for the host fetch to carry over the Routes bridge, so each
// request is read against a base. Credentials are not recorded: in NSH the
// native connection adds them (README, the route bridge).

switchRuntimeEndpoint({ apiBaseUrl: "https://fetch.test", runtimeKey: "fetch-cases" });

let request;
let open = () => undefined;
let gate = Promise.resolve();
beforeEach(() => {
  request = spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input), "https://base.invalid");
    if (url.pathname === "/api/config/slow") await gate;
    return new Response(JSON.stringify({ path: url.pathname }), { status: url.pathname.endsWith("/missing") ? 404 : 200 });
  });
});
afterEach(() => { request.mockRestore(); m.setRuntimeRequestObserver(null); });

const seen = () => request.mock.calls.map(([input, init]) => {
  const url = new URL(String(input instanceof Request ? input.url : input), "https://base.invalid");
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  return [
    url.pathname + url.search,
    String(init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase(),
    headers.get("content-type"),
    headers.get("x-opencode-directory"),
    headers.get("x-opencode-directory-encoding"),
    typeof init?.body === "string" ? init.body : null,
  ];
});

describe("lib/runtime-fetch", () => {
  test("exports", () => {
    expect(Object.keys(m).sort());
  });

  test("header helpers", () => {
    expect(["plain", "café", "проєкт", "", "ÿ", "Ā"].map((value) => m.isLatin1Safe(value)));
    expect([
      m.sanitizeHeadersForBrowser(undefined),
      m.sanitizeHeadersForBrowser({}),
      m.sanitizeHeadersForBrowser({ accept: "application/json" }),
      m.sanitizeHeadersForBrowser({ "x-opencode-directory": "/home/user/проєкт" }),
      m.sanitizeHeadersForBrowser([["x-title", "naïve"], ["x-name", "名前"]]),
      m.sanitizeHeadersForBrowser(new Headers({ "X-OpenCode-Directory": "/srv/data" })),
    ]);
    const proxied = (url) => Array.from(m.addRuntimeProxyHeaders(url, new Headers()).entries());
    expect([proxied("https://abc.ngrok-free.app/api"), proxied("https://abc.ngrok.io/x"), proxied("https://example.com/api"), proxied("/api/config"), proxied("not a url")]);
  });

  test("requests keep their path, query, method, body and directory", async () => {
    await m.runtimeFetch("/api/session", { method: "post", headers: { "content-type": "application/json" }, body: JSON.stringify({ a: 1 }) });
    await m.runtimeFetch("/api/file", { query: { path: "/repo/a b.ts", limit: 5, skip: null } });
    await m.runtimeFetch("/api/file", { query: new URLSearchParams([["x", "1"], ["x", "2"]]) });
    await m.runtimeFetch("/api/find", { headers: { "x-opencode-directory": "/repo/проєкт" } });
    await m.runtimeFetch("/api/find", { directory: "/repo" });
    const missing = await m.runtimeFetch("/api/missing");
    expect([seen(), missing.status]);
  });

  test("identical reads at once share one request", async () => {
    gate = new Promise((done) => { open = done; });
    const first = m.runtimeFetch("/api/config/slow");
    const second = m.runtimeFetch("/api/config/slow");
    const third = m.runtimeFetch("/api/config/slow", { headers: { "x-opencode-directory": "/other" } });
    setTimeout(() => open(), 0);
    const bodies = await Promise.all([first, second, third].map((response) => response.then((r) => r.json())));
    expect([bodies, request.mock.calls.length]);
  });

  test("the observer sees method, path and status", async () => {
    const observed = [];
    m.setRuntimeRequestObserver(({ method, url, status }) => observed.push([method, new URL(url, "https://base.invalid").pathname, status]));
    await m.runtimeFetch("/api/project");
    await m.runtimeFetch("/api/missing", { method: "DELETE" });
    m.setRuntimeRequestObserver(null);
    await m.runtimeFetch("/api/project");
    expect(observed);
  });
});
