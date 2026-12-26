import { describe, expect, test } from "nsh/test";

import type { SessionGroup } from "@/components/session/sidebar/types";

import { groupStatuses } from "../../src/app/sidebar/group-status-rules";

const group = (id: string, directory: string): SessionGroup => ({
  id, label: id, branch: null, description: null, isMain: true, worktree: null, directory, sessions: [],
});
const read = (over: Partial<Parameters<typeof groupStatuses>[0]>) => {
  const statuses = groupStatuses({
    sections: [{ project: { id: "a" }, groups: [group("root", "/a")] }, { project: { id: "b" }, groups: [group("root", "/b")] }],
    chatGroup: group("chats", "/chats"),
    loaded: new Set(), failed: new Set(), listLoaded: false, listFailed: false, startFailed: new Set(), paused: () => false, ...over,
  });
  return ["a:root", "b:root", "activity:chats"].map((key) => statuses.get(key)?.state);
};

describe("what an empty group says about its sessions", () => {
  test("before anything loads every group is loading; a failed list offers a retry on each", () => {
    expect(read({})).toEqual(["loading", "loading", "loading"]);
    expect(read({ listFailed: true })).toEqual(["load-failed", "load-failed", "load-failed"]);
  });

  test("a directory read on its own is complete while the list still loads, and one that failed says so", () => {
    expect(read({ loaded: new Set(["/a"]), failed: new Set(["/b"]) })).toEqual(["ready", "load-failed", "loading"]);
  });

  test("once the whole list has loaded, a failed read leaves the groups as they are: the list has those sessions", () => {
    expect(read({ listLoaded: true, listFailed: true, failed: new Set(["/b"]) })).toEqual(["ready", "ready", "ready"]);
  });

  test("a folder that could not start, or that waits for trust, says so although the whole list has loaded; trust comes first", () => {
    const startFailed = new Set(["/a", "/b"]);
    expect(read({ listLoaded: true, startFailed })).toEqual(["initialization-failed", "initialization-failed", "ready"]);
    expect(read({ listLoaded: true, startFailed, paused: (directory) => directory !== "/a" })).toEqual(["initialization-failed", "trust-paused", "trust-paused"]);
  });
});
