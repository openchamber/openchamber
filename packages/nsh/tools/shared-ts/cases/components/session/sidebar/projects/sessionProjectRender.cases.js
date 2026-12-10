import { describe, expect, test } from "bun:test";
import {
  buildGroupRenderDescriptors,
  resolveSearchResultPlacement,
  selectRenderedProjectSections
} from "@/components/session/sidebar/projects/sessionProjectRender";
const group = (id, isMain, sessions, isArchivedBucket) => {
  const value = { id, label: id, branch: null, description: null, isMain };
  if (isArchivedBucket !== undefined)
    value.isArchivedBucket = isArchivedBucket;
  value.worktree = null;
  value.directory = `/${id}`;
  value.sessions = Array.from({ length: sessions }, (_, i) => ({ id: `${id}-s${i}` }));
  return value;
};
const section = (id, groups) => ({ project: { id, normalizedPath: `/${id}` }, groups });
const describeGroups = (result) => result.map((entry) => ({ id: entry.group.id, groupKey: entry.groupKey, projectId: entry.projectId, hideGroupLabel: entry.hideGroupLabel }));

describe("selectRenderedProjectSections", () => {
  const sections = [section("p1", []), section("p2", []), section("p3", [])];
  test("multi project", () => {
    expect(selectRenderedProjectSections(sections, false, "p2").map((s) => s.project.id));
  });
  test("single project", () => {
    expect(selectRenderedProjectSections(sections, true, "p2").map((s) => s.project.id));
  });
  test("single project null id", () => {
    expect(selectRenderedProjectSections(sections, true, null));
  });
  test("single project unknown id", () => {
    expect(selectRenderedProjectSections(sections, true, "zzz"));
  });
});

describe("resolveSearchResultPlacement", () => {
  test("matches", () => {
    expect(resolveSearchResultPlacement(true));
  });
  test("no matches", () => {
    expect(resolveSearchResultPlacement(false));
  });
});

describe("buildGroupRenderDescriptors", () => {
  test("no groups", () => {
    expect(buildGroupRenderDescriptors(section("p", []), { mainWorkspaceOnly: false }));
  });
  test("main with sessions, all groups", () => {
    expect(describeGroups(buildGroupRenderDescriptors(section("p", [group("wt1", false, 1), group("main", true, 2), group("wt2", false, 0)]), { mainWorkspaceOnly: false })));
  });
  test("main with sessions, main only", () => {
    expect(describeGroups(buildGroupRenderDescriptors(section("p", [group("wt1", false, 1), group("main", true, 2), group("arch", false, 3, true)]), { mainWorkspaceOnly: true })));
  });
  test("empty main, worktree with sessions, main only", () => {
    expect(describeGroups(buildGroupRenderDescriptors(section("p", [group("main", true, 0), group("wt1", false, 1)]), { mainWorkspaceOnly: true })));
  });
  test("all empty, main exists", () => {
    expect(describeGroups(buildGroupRenderDescriptors(section("p", [group("wt1", false, 0), group("main", true, 0)]), { mainWorkspaceOnly: true })));
  });
  test("all empty, no main", () => {
    expect(describeGroups(buildGroupRenderDescriptors(section("p", [group("wt1", false, 0), group("wt2", false, 0)]), { mainWorkspaceOnly: true })));
  });
  test("no main, all groups", () => {
    expect(describeGroups(buildGroupRenderDescriptors(section("p", [group("wt1", false, 0), group("wt2", false, 2)]), { mainWorkspaceOnly: false })));
  });
  test("archived bucket is the primary group", () => {
    expect(describeGroups(buildGroupRenderDescriptors(section("p", [group("arch", false, 2, true)]), { mainWorkspaceOnly: true })));
  });
  test("two mains, all groups", () => {
    expect(describeGroups(buildGroupRenderDescriptors(section("p", [group("m1", true, 0), group("m2", true, 1), group("wt", false, 1)]), { mainWorkspaceOnly: false })));
  });
});
