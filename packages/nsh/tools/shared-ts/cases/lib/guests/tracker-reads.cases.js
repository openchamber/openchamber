import { describe, expect, test } from "bun:test";
import { readGuestTracker } from "@/lib/guests/tracker-reads";
const summary = (id, extra = {}) => ({
  instance: "workspace-1",
  id,
  identifier: `ENG-${id}`,
  title: `Item ${id}`,
  ...extra
});
const makeTrackers = (log, overrides = {}) => ({
  providers: async () => {
    log.push(["providers"]);
    return [
      { id: "linear", name: "Linear", stateFilters: ["open", "done"], capabilities: { filters: { people: true, priority: false } } },
      { id: "jira", name: "Jira", stateFilters: [], capabilities: { filters: { people: false, priority: true } } }
    ];
  },
  list: async (provider, options) => {
    log.push(["list", provider, options]);
    return {
      connected: true,
      items: [summary("1"), summary("2", { parent: summary("0", { parent: summary("root") }) })],
      nextCursor: "c2"
    };
  },
  get: async (provider, id) => {
    log.push(["get", provider, id]);
    return {
      connected: true,
      item: { ...summary(id, { parent: summary("p") }), description: "body", children: [summary("c1"), summary("c2", { parent: summary(id) })] }
    };
  },
  ...overrides
});

describe("readGuestTracker", () => {
  test("no provider", async () => {
    expect(await readGuestTracker(null, { op: "list" }, makeTrackers([])));
    expect(await readGuestTracker("", { op: "list" }, makeTrackers([])));
  });
  test("no trackers api", async () => {
    expect(await readGuestTracker("linear", { op: "list" }, undefined));
  });
  test("list strips instance", async () => {
    const log = [];
    expect(await readGuestTracker("linear", { op: "list", options: { state: "open" } }, makeTrackers(log)));
    expect(log);
  });
  test("list disconnected passes through", async () => {
    const trackers = makeTrackers([], { list: async () => ({ connected: false, reason: "signed-out" }) });
    expect(await readGuestTracker("linear", { op: "list" }, trackers));
  });
  test("list empty", async () => {
    const trackers = makeTrackers([], { list: async () => ({ connected: true, items: [] }) });
    expect(await readGuestTracker("linear", { op: "list" }, trackers));
  });
  test("get strips instance from item, parent and children", async () => {
    const log = [];
    expect(await readGuestTracker("linear", { op: "get", id: "42" }, makeTrackers(log)));
    expect(log);
  });
  test("get item without children", async () => {
    const trackers = makeTrackers([], { get: async () => ({ connected: true, item: summary("7") }) });
    expect(await readGuestTracker("linear", { op: "get", id: "7" }, trackers));
  });
  test("get missing item", async () => {
    const trackers = makeTrackers([], { get: async () => ({ connected: true, item: null }) });
    expect(await readGuestTracker("linear", { op: "get", id: "x" }, trackers));
  });
  test("get disconnected", async () => {
    const trackers = makeTrackers([], { get: async () => ({ connected: false }) });
    expect(await readGuestTracker("linear", { op: "get", id: "x" }, trackers));
  });
  test("filters for a known provider", async () => {
    expect(await readGuestTracker("linear", { op: "filters" }, makeTrackers([])));
    expect(await readGuestTracker("jira", { op: "filters" }, makeTrackers([])));
  });
  test("filters for an unknown provider", async () => {
    expect(await readGuestTracker("asana", { op: "filters" }, makeTrackers([])));
  });
  test("thrown error message is trimmed", async () => {
    const trackers = makeTrackers([], { list: async () => {
      throw new Error("  rate limited  ");
    } });
    expect(await readGuestTracker("linear", { op: "list" }, trackers));
  });
  test("blank error message falls back", async () => {
    const trackers = makeTrackers([], { get: async () => {
      throw new Error("   ");
    } });
    expect(await readGuestTracker("linear", { op: "get", id: "1" }, trackers));
  });
  test("non-error throw falls back", async () => {
    const trackers = makeTrackers([], { list: async () => {
      throw "plain string";
    } });
    expect(await readGuestTracker("linear", { op: "list" }, trackers));
  });
  test("unknown op goes to filters", async () => {
    expect(await readGuestTracker("linear", { op: "other" }, makeTrackers([])));
  });
});
