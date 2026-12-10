import { describe, expect, test } from "bun:test";
import {
  createPendingDraftWorktreeRequest,
  isDraftSendWaiting,
  isPendingDraftWorktreeRequest,
  noteDraftSendWaiting,
  rejectPendingDraftWorktreeRequest,
  resolvePendingDraftWorktreeRequest,
  subscribeDraftSendWaiting,
  waitForPendingDraftWorktreeRequest
} from "@/lib/worktrees/pendingDraftWorktree";

describe("pending draft worktree requests", () => {
  test("id shape", () => {
    expect(/^worktree_\d+_[a-z0-9]{1,6}$/.test(createPendingDraftWorktreeRequest()));
  });
  test("is pending for null, undefined, empty and unknown", () => {
    expect([
      isPendingDraftWorktreeRequest(null),
      isPendingDraftWorktreeRequest(undefined),
      isPendingDraftWorktreeRequest(""),
      isPendingDraftWorktreeRequest("worktree_0_none")
    ]);
  });
  test("create, resolve, wait", async () => {
    const id = createPendingDraftWorktreeRequest();
    expect(isPendingDraftWorktreeRequest(id));
    const waiting = waitForPendingDraftWorktreeRequest(id);
    resolvePendingDraftWorktreeRequest(id, "/repo/.worktrees/a");
    expect(isPendingDraftWorktreeRequest(id));
    expect(await waiting);
  });
  test("resolved without keep is not found afterwards", async () => {
    const id = createPendingDraftWorktreeRequest();
    resolvePendingDraftWorktreeRequest(id, "/repo/b");
    expect(await waitForPendingDraftWorktreeRequest(id).catch((error) => error.message));
  });
  test("resolved with keep stays readable", async () => {
    const id = createPendingDraftWorktreeRequest();
    resolvePendingDraftWorktreeRequest(id, "C:\\repo\\worktree", { keep: true });
    expect(isPendingDraftWorktreeRequest(id));
    expect(await waitForPendingDraftWorktreeRequest(id));
    expect(await waitForPendingDraftWorktreeRequest(id));
  });
  test("second resolve is ignored", async () => {
    const id = createPendingDraftWorktreeRequest();
    const waiting = waitForPendingDraftWorktreeRequest(id);
    resolvePendingDraftWorktreeRequest(id, "/first");
    resolvePendingDraftWorktreeRequest(id, "/second", { keep: true });
    expect(await waiting);
    expect(await waitForPendingDraftWorktreeRequest(id).catch((error) => error.message));
  });
  test("reject", async () => {
    const id = createPendingDraftWorktreeRequest();
    const waiting = waitForPendingDraftWorktreeRequest(id);
    rejectPendingDraftWorktreeRequest(id, new Error("git failed"));
    expect(isPendingDraftWorktreeRequest(id));
    expect(await waiting.catch((error) => error));
  });
  test("reject and resolve on unknown id do nothing", async () => {
    rejectPendingDraftWorktreeRequest("missing", new Error("x"));
    resolvePendingDraftWorktreeRequest("missing", "/x", { keep: true });
    expect(await waitForPendingDraftWorktreeRequest("missing").catch((error) => error.message));
  });
});

describe("draft send waiting", () => {
  test("null, undefined and empty", () => {
    expect([isDraftSendWaiting(null), isDraftSendWaiting(undefined), isDraftSendWaiting("")]);
  });
  test("note and listener calls", () => {
    const calls = [];
    const stop = subscribeDraftSendWaiting(() => calls.push(`notified:${isDraftSendWaiting("d1")}`));
    noteDraftSendWaiting("d1", true);
    noteDraftSendWaiting("d1", true);
    expect(isDraftSendWaiting("d1"));
    noteDraftSendWaiting("d1", false);
    noteDraftSendWaiting("d1", false);
    expect(isDraftSendWaiting("d1"));
    stop();
    noteDraftSendWaiting("d1", true);
    expect(calls);
    expect(isDraftSendWaiting("d1"));
    noteDraftSendWaiting("d1", false);
  });
  test("two listeners", () => {
    const calls = [];
    const stopA = subscribeDraftSendWaiting(() => calls.push("a"));
    const stopB = subscribeDraftSendWaiting(() => calls.push("b"));
    noteDraftSendWaiting("d2", true);
    stopA();
    noteDraftSendWaiting("d2", false);
    stopB();
    stopB();
    expect(calls);
  });
  test("ids are independent", () => {
    noteDraftSendWaiting("x", true);
    expect([isDraftSendWaiting("x"), isDraftSendWaiting("y")]);
    noteDraftSendWaiting("x", false);
  });
});
