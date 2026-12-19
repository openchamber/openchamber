import { describe, expect, test } from "nsh/test";

import { sidebarWorktrees } from "../../src/app/sidebar/worktree-lists";

const PROJECT = "/work/app";
const worktree = (path: string) => ({ path, branch: path.slice(1), projectDirectory: PROJECT, label: path });
const lists = (native: string[], published: string[] | null, status?: "loading" | "ready" | "error") => (sidebarWorktrees(
  [{ normalizedPath: PROJECT }],
  new Map([[PROJECT, native.map(worktree)]]),
  new Map(published ? [[PROJECT, published.map(worktree)]] : []),
  new Map(status ? [[PROJECT, status]] : []),
).get(PROJECT) ?? []).map(({ path }) => path);

describe("the sidebar's worktrees", () => {
  test("the first native list shows until the app has read its own", () => {
    expect(lists(["/a"], null, "loading")).toEqual(["/a"]);
    expect(lists(["/a"], null, "error")).toEqual(["/a"]);
  });

  test("the app's own list wins, so a created or deleted worktree shows at once", () => {
    expect(lists(["/a"], ["/a", "/b"], "ready")).toEqual(["/a", "/b"]);
    expect(lists(["/a"], null, "ready")).toEqual([]);
    expect(lists(["/a"], ["/b"], "loading")).toEqual(["/b"]);
  });
});
