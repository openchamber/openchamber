import { describe, expect, test } from "bun:test";
import { reconcileRegisteredContextDirectories } from "@/components/session/sidebar/list/registeredContextDirectories";
const run = (registered, runtimeKey, shown) => {
  const map = new Map(registered);
  const released = [];
  reconcileRegisteredContextDirectories(map, runtimeKey, new Set(shown), (key, directory) => released.push(`${key}|${directory}`));
  return { registered: [...map.entries()], released };
};

describe("reconcileRegisteredContextDirectories", () => {
  test("empty", () => {
    expect(run([], "rt", []));
  });
  test("new directories registered", () => {
    expect(run([], "rt", ["/a", "/b"]));
  });
  test("kept directories stay", () => {
    expect(run([["/a", "rt"]], "rt", ["/a"]));
  });
  test("hidden directories released", () => {
    expect(run([["/a", "rt"], ["/b", "rt"]], "rt", ["/b"]));
  });
  test("runtime switch releases with old key", () => {
    expect(run([["/a", "old"], ["/b", "old"]], "new", ["/a"]));
  });
  test("nothing shown releases all", () => {
    expect(run([["/a", "rt"], ["C:\\repo", "other"]], "rt", []));
  });
});
