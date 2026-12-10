import { expect, test } from "bun:test";
import { matchSidebarHubProject } from "@/lib/locations/matchSidebarHubProject";

test("prefer the explicit normalized hub root over the remaining roots", () => {
  expect(matchSidebarHubProject({ hubProjectDirectory: "/a/", hubProjectDirectories: ["/b"] }, new Set(["/a", "/b"]))).toBe("/a");
});

test("match only registered directories, not their ancestors", () => {
  const project = { hubProjectDirectory: null, hubProjectDirectories: ["/a/sub", "/b"] };
  expect(matchSidebarHubProject(project, new Set(["/a"]))).toBe(null);
  expect(matchSidebarHubProject(project, new Set(["/b"]))).toBe("/b");
});
