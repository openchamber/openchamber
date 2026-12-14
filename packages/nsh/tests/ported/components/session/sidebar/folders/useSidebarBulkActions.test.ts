import { describe, expect, test } from "nsh/test";

import { resolveBulkDeleteConfirmation, resolveSelectionFolderIds, resolveSelectionFolderScopes } from "../../../../../../src/ported/components/session/sidebar/folders/useSidebarBulkActions";

describe("bulk sidebar project scopes", () => {
  test("uses every project-owned root and worktree or the requested directory", () => {
    const scopes = () => [{ scopeKey: "/repo", directory: "/repo" }, { scopeKey: "/tree", directory: "/tree" }];
    expect(resolveSelectionFolderScopes("project", scopes)).toEqual(["/repo", "/tree"]);
    expect(resolveSelectionFolderScopes("/workspace/vscode", () => [])).toEqual(["/workspace/vscode"]);
    expect(resolveSelectionFolderScopes(null, scopes)).toEqual([]);
  });

  test("only matching owners move, and one unresolved owner blocks the move", () => {
    const owners = new Map([["mine", "project-a"], ["other", "project-b"], ["chat", "/chats"]]);
    expect(resolveSelectionFolderIds(["mine"], "project-a", owners)).toEqual(["mine"]);
    expect(resolveSelectionFolderIds(["mine", "other"], "project-a", owners)).toEqual(["mine"]);
    expect(resolveSelectionFolderIds(["other"], "project-a", owners)).toEqual([]);
    expect(resolveSelectionFolderIds(["mine", "unknown"], "project-a", owners)).toEqual([]);
    expect(resolveSelectionFolderIds(["mine"], null, owners)).toEqual([]);
    expect(resolveSelectionFolderIds(["chat"], "/chats", owners)).toEqual(["chat"]);
  });
});

describe("bulk confirmation authority", () => {
  const value = { sessionIds: ["a", "b"], sessionCount: 2, archivedBucket: true };
  const archived = new Map([["a", { time: { archived: 1 } }], ["b", { time: { archived: 2 } }]]);

  test("executes the unchanged immutable confirmation", () => {
    expect(resolveBulkDeleteConfirmation(value, archived)).toEqual({ ready: true, value });
  });

  test("changed targets require new confirmation and keep the requested hard-delete mode", () => {
    expect(resolveBulkDeleteConfirmation(value, new Map([["a", { time: { archived: 0 } }]]))).toEqual({
      ready: false, value: { sessionIds: ["a"], sessionCount: 1, archivedBucket: true },
    });
  });

  test("an all-archived selection forces reconfirmation of an archive request", () => {
    expect(resolveBulkDeleteConfirmation({ ...value, archivedBucket: false }, archived)).toEqual({ ready: false, value });
    expect(resolveBulkDeleteConfirmation(value, new Map())).toEqual({ ready: false, value: null });
  });
});
