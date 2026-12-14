import { describe, expect, test } from "nsh/test";

import type { SessionDraft } from "@/stores/useSessionDraftsStore";

import { sessionDraftRowActions, type SessionDraftRowDeps } from "../../src/ui/session-draft-row-actions";

const draft: SessionDraft = {
  id: "d1",
  directory: "/work/relay-desk",
  projectId: "p1",
  targetFolderId: "f1",
  text: "Fix the flaky reconnect test",
  mentions: [],
  attachments: [],
  createdAt: 1,
  updatedAt: 1,
};

type Call = [string, ...unknown[]];

const harness = (open: boolean, opened = true, discarded: Promise<void> = Promise.resolve()) => {
  const calls: Call[] = [];
  const pending: Promise<unknown>[] = [];
  const deps: SessionDraftRowDeps = {
    isOpen: () => open,
    closeMainSurfaces: () => calls.push(["closeMainSurfaces"]),
    openDraft: (value) => {
      calls.push(["openDraft", value.id]);
      const result = Promise.resolve(opened);
      pending.push(result);
      return result;
    },
    discardDraft: (id) => {
      calls.push(["discardDraft", id]);
      pending.push(discarded);
      return discarded;
    },
    clearComposer: (value) => calls.push(["clearComposer", value.id]),
    openNewSessionDraft: (options) => calls.push(["openNewSessionDraft", options]),
    error: (message) => calls.push(["error", message]),
  };
  const navigated: string[] = [];
  const settle = async (): Promise<void> => {
    await Promise.allSettled(pending);
  };
  return { calls, navigated, settle, actions: sessionDraftRowActions(draft, () => navigated.push("nav"), deps) };
};

describe("a saved draft row's actions, as React's useSessionDraftRow", () => {
  test("open closes the main surfaces, navigates and opens the draft", async () => {
    const { calls, navigated, settle, actions } = harness(false);
    actions.open();
    await settle();
    expect(navigated).toEqual(["nav"]);
    expect(calls).toEqual([["closeMainSurfaces"], ["openDraft", "d1"]]);
  });

  test("open on the draft already open only closes the surfaces", async () => {
    const { calls, settle, actions } = harness(true);
    actions.open();
    await settle();
    expect(calls).toEqual([["closeMainSurfaces"]]);
  });

  test("a draft whose attachments are missing reports it", async () => {
    const { calls, settle, actions } = harness(false, false);
    actions.open();
    await settle();
    expect(calls.filter(([kind]) => kind === "error")).toHaveLength(1);
  });

  test("discarding a closed draft only discards it", async () => {
    const { calls, settle, actions } = harness(false);
    actions.discard();
    await settle();
    expect(calls).toEqual([["discardDraft", "d1"]]);
  });

  test("discarding the open draft clears its composer and opens a fresh draft in its place", async () => {
    const { calls, settle, actions } = harness(true);
    actions.discard();
    await settle();
    expect(calls).toEqual([
      ["discardDraft", "d1"],
      ["clearComposer", "d1"],
      ["openNewSessionDraft", { selectedProjectId: "p1", directoryOverride: "/work/relay-desk", targetFolderId: "f1" }],
    ]);
  });

  test("a failed discard is reported", async () => {
    const { calls, settle, actions } = harness(false, true, Promise.reject(new Error("offline")));
    actions.discard();
    await settle();
    expect(calls.filter(([kind]) => kind === "error")).toHaveLength(1);
  });
});
