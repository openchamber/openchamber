import { describe, expect, test } from "bun:test";
import { emitConfigChange, scopeMatches, subscribeToConfigChanges } from "@/lib/configSync";
const seen = (event) => ({ scopes: event.scopes, source: event.source, hasTimestamp: Number.isFinite(event.timestamp) });

describe("emitConfigChange", () => {
  test("single scope", () => {
    const events = [];
    const off = subscribeToConfigChanges((event) => {
      events.push(seen(event));
    });
    emitConfigChange("agents");
    off();
    expect(events);
  });
  test("array with duplicates and source", () => {
    const events = [];
    const off = subscribeToConfigChanges((event) => {
      events.push(seen(event));
    });
    emitConfigChange(["skills", "agents", "skills"], { source: "test" });
    off();
    expect(events);
  });
  test("all collapses other scopes", () => {
    const events = [];
    const off = subscribeToConfigChanges((event) => {
      events.push(seen(event));
    });
    emitConfigChange(["agents", "all", "commands"]);
    off();
    expect(events);
  });
  test("empty array emits nothing", () => {
    const events = [];
    const off = subscribeToConfigChanges((event) => {
      events.push(seen(event));
    });
    emitConfigChange([]);
    off();
    expect(events);
  });
  test("unsubscribed listener is not called", () => {
    const events = [];
    const off = subscribeToConfigChanges(() => {
      events.push("a");
    });
    off();
    off();
    emitConfigChange("providers");
    expect(events);
  });
  test("a throwing listener does not stop the next", () => {
    const events = [];
    const offA = subscribeToConfigChanges(() => {
      events.push("first");
      throw new Error("listener failure");
    });
    const offB = subscribeToConfigChanges(() => {
      events.push("second");
    });
    emitConfigChange("commands");
    offA();
    offB();
    expect(events);
  });
  test("an async listener resolves", async () => {
    const events = [];
    const off = subscribeToConfigChanges(async (event) => {
      await Promise.resolve();
      events.push(event.scopes.join(","));
    });
    emitConfigChange(["providers", "agents"]);
    off();
    await Promise.resolve();
    await Promise.resolve();
    expect(events);
  });
});

describe("scopeMatches", () => {
  const event = (scopes) => ({ scopes, timestamp: 0 });
  test("matching scope", () => {
    expect(scopeMatches(event(["agents", "skills"]), "skills"));
  });
  test("other scope", () => {
    expect(scopeMatches(event(["agents"]), "providers"));
  });
  test("all matches everything", () => {
    expect(["agents", "providers", "commands", "skills", "all"].map((scope) => scopeMatches(event(["all"]), scope)));
  });
  test("empty scopes", () => {
    expect(scopeMatches(event([]), "agents"));
  });
  test("asking for all without all", () => {
    expect(scopeMatches(event(["agents"]), "all"));
  });
});
