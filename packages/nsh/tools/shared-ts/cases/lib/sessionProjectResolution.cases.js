import { expect, test } from "bun:test";
import { resolveSessionProject } from "@/lib/sessionProjectResolution";

const projects = [{ id: "main", path: "/work/main" }, { id: "other", path: "/other" }];
const trees = new Map([["/other", [{ path: "/work/main/tree", projectDirectory: "/other" }]]]);

test("a deeper worktree overrides the enclosing project at a directory boundary", () => {
  expect(resolveSessionProject(projects, trees, "/work/main/tree/file", null)?.id).toBe("other");
  expect(resolveSessionProject(projects, trees, "/work/main/treehouse", null)?.id).toBe("main");
});

test("an explicit space project resolves outside its checkout", () => {
  expect(resolveSessionProject(projects, trees, "/spaces/abcdef123456/repo", "/other")?.id).toBe("other");
});
