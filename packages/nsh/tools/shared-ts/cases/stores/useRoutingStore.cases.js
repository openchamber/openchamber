import { describe, expect, test } from "bun:test";
import * as routing from "@/stores/useRoutingStore";
import { switchRuntimeEndpoint } from "@/lib/runtime-switch";

// Requests are parsed against a base, as in cases/lib/magicPrompts.cases.js, so the
// absolute URLs of packages/ui and NSH's same-origin paths record the same path.
const BASE = "http://route.invalid";
const SERVER = { available: true, autoReady: true, jevAvailable: true, tokenPresent: true, jevSource: "typesafe", config: null, builtins: [] };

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
      body: typeof init?.body === "string" ? init.body : null,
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
const view = (s) => ({ available: s.available, autoReady: s.autoReady, jevAvailable: s.jevAvailable, tokenPresent: s.tokenPresent, jevSource: s.jevSource, loaded: s.loaded, loadError: s.loadError, classifier: s.classifier, customEndpoint: s.customEndpoint, decisions: s.decisions });

describe("stores/useRoutingStore", () => {
  test("exports", () => {
    expect(Object.keys(routing).sort());
  });

  test("selectors follow the applied state, and a runtime reset drops it", () => {
    const store = routing.createRoutingStore();
    const read = () => [routing.selectAutoReady(store.getState()), routing.selectSafetyNetAvailable(store.getState())];
    expect(read());
    store.getState().applyState({ ...SERVER, jevAvailable: false });
    expect(read());
    store.getState().recordDecision({ sessionId: "s1", at: 1, category: "hard", confidence: 0.9, reason: "routed" });
    store.getState().recordDecision({ sessionId: "s1", at: 2, category: null, confidence: 0.3, reason: "low-confidence" });
    expect(view(store.getState()));
    store.getState().resetForRuntime();
    expect([read(), view(store.getState())]);
  });

  test("a load reads the connected server's routing", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://runtime-a.test", runtimeKey: "runtime-a" });
    const store = routing.createRoutingStore();
    const body = { ...SERVER, classification: { selected: "gemini", effective: null, sources: [{ id: "gemini", usable: true }, { id: "unknown", usable: true }] } };
    const { result, calls } = await withRequests(json(body), () => store.getState().load());
    expect([result, calls, view(store.getState())]);
  });

  test("a failed load keeps its message, a missing route reads as unavailable", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://runtime-a.test", runtimeKey: "runtime-a" });
    const failed = routing.createRoutingStore();
    await withRequests(json({ error: "Routing is off" }, 500), () => failed.getState().load());
    const bare = routing.createRoutingStore();
    await withRequests(json({}, 500), () => bare.getState().load());
    const missing = routing.createRoutingStore();
    await withRequests(json({}, 404), () => missing.getState().load());
    expect([view(failed.getState()), view(bare.getState()), view(missing.getState())]);
  });

  test("a machine's store writes to its classification route", async () => {
    switchRuntimeEndpoint({ apiBaseUrl: "https://runtime-a.test", runtimeKey: "runtime-a" });
    const store = routing.routingStoreForMachine("123456789abc");
    expect(store === routing.routingStoreForMachine("123456789abc"));
    const { result, calls } = await withRequests(json(SERVER), async () => {
      await store.getState().setToken("fixture");
      await store.getState().clearGeminiKey();
      await store.getState().setClassifierSource("gemini");
    });
    expect([result, calls, view(store.getState())]);
    const config = await withRequests(json(SERVER), () => store.getState().saveConfig({ enabled: true, fallback: null, minConfidence: 0.5, safetyNet: { enabled: false, threshold: 0.5 }, categories: [] }));
    expect([config.result, config.calls.length]);
  });

  test("availability without routing does not load", async () => {
    const store = routing.createRoutingStore();
    const { calls } = await withRequests(json(SERVER), async () => {
      store.getState().applyAvailability({ available: false, autoReady: false, jevAvailable: true, tokenPresent: true, jevSource: "typesafe" });
    });
    expect([calls.length, view(store.getState())]);
  });
});
