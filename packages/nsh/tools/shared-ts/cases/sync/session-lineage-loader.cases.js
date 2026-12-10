import { describe, expect, test } from "bun:test";
import {
  loadSessionChildren,
  loadSessionLineage,
  readDirectoryWindowChildren,
  setSessionLineageLoaders
} from "@/sync/session-lineage-loader";

describe("session lineage loaders", () => {
  test("defaults before any loader is set", async () => {
    expect([
      await loadSessionChildren(["a"]),
      await loadSessionLineage([]),
      await readDirectoryWindowChildren("/repo", ["a"])
    ]);
  });
  test("installed loaders receive the arguments", async () => {
    const calls = [];
    setSessionLineageLoaders({
      children: async (ids) => {
        calls.push(["children", [...ids]]);
        return false;
      },
      lineage: async (ids) => {
        calls.push(["lineage", [...ids]]);
        return true;
      },
      directoryChildren: async (directory, activeIds) => {
        calls.push(["directory", directory, activeIds]);
        return directory === "/none" ? null : [{ id: "c1", parentID: "a" }];
      }
    });
    expect([
      await loadSessionChildren(new Set(["a", "b"])),
      await loadSessionLineage(["x"]),
      await readDirectoryWindowChildren("C:\\repo", ["a"]),
      await readDirectoryWindowChildren("/none", [])
    ]);
    expect(calls);
  });
  test("rejecting loader", async () => {
    setSessionLineageLoaders({
      children: async () => {
        throw new Error("offline");
      },
      lineage: async () => true,
      directoryChildren: async () => []
    });
    expect(await loadSessionChildren(["a"]).catch((error) => error.message));
  });
});
