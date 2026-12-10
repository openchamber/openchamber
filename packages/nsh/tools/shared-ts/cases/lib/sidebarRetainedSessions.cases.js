import { describe, expect, test } from "bun:test";
import {
  clearSidebarRetainedSessionIds,
  getSidebarRetainedSessionIds,
  setSidebarRetainedSessionIds
} from "@/lib/sidebarRetainedSessions";

describe("sidebar retained sessions", () => {
  test("starts empty after clear", () => {
    clearSidebarRetainedSessionIds();
    expect(getSidebarRetainedSessionIds());
  });
  test("set, repeat, change", () => {
    clearSidebarRetainedSessionIds();
    expect(setSidebarRetainedSessionIds(["a", "b"]));
    expect(getSidebarRetainedSessionIds());
    expect(setSidebarRetainedSessionIds(["a", "b"]));
    expect(setSidebarRetainedSessionIds(["b", "a"]));
    expect(getSidebarRetainedSessionIds());
    expect(setSidebarRetainedSessionIds(["b"]));
    expect(getSidebarRetainedSessionIds());
  });
  test("empty list after clear and after a set", () => {
    clearSidebarRetainedSessionIds();
    expect(setSidebarRetainedSessionIds([]));
    expect(getSidebarRetainedSessionIds());
    expect(setSidebarRetainedSessionIds([]));
  });
  test("caps at 400 ids", () => {
    clearSidebarRetainedSessionIds();
    const ids = Array.from({ length: 450 }, (_, index) => `s${index}`);
    expect(setSidebarRetainedSessionIds(ids));
    const stored = getSidebarRetainedSessionIds();
    expect([stored?.length, stored?.[0], stored?.[399]]);
    expect(setSidebarRetainedSessionIds(ids.slice(0, 400)));
    expect(setSidebarRetainedSessionIds(ids.slice(0, 401)));
    expect(setSidebarRetainedSessionIds(ids.slice(0, 399)));
  });
  test("stored list is a copy", () => {
    clearSidebarRetainedSessionIds();
    const ids = ["x", "y"];
    setSidebarRetainedSessionIds(ids);
    ids.push("z");
    expect(getSidebarRetainedSessionIds());
    clearSidebarRetainedSessionIds();
    expect(getSidebarRetainedSessionIds());
  });
});
