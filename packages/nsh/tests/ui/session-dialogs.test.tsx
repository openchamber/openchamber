import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionDialogCase, sessionDialogInput } from "../../src/ui/session-dialogs.states";
import reactDark from "../../units/session-dialogs/react.dark.layout.json";
import reactLight from "../../units/session-dialogs/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "session-dialogs";
const worktree = "id:worktree-many";

describe("SessionDialogs", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`${scheme} shows the same worktree dialog content as React`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const id of ["worktree-many", "worktree-many-body", "worktree-many-sessions", "worktree-many-worktree", "worktree-many-confirm"]) {
        const react = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!react) throw new Error(`Missing React node ${id}`);
        const native = app.layout(`id:${id}`);
        if (!native) throw new Error(`Missing native node ${id}`);
        expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: react.background });
      }
      // The dialog and its two tiles report all their texts as one string, so only the single texts are looked up.
      for (const part of ["title", "keep", "local", "remote", "cancel", "confirm"]) {
        const node = reference.nodes.find(({ testID }: { testID: string | null }) => testID === `worktree-many-${part}`);
        expect(app.texts()).toContain(node?.text);
      }
      expect(app.texts()).toContain("7");
    });
  }

  test("opens the worktree confirmation with five sessions and a remaining count", async () => {
    const app = await openUnit(unit);
    expect(app.shows("role:dialog[Delete worktree]")).toBe(true);
    expect(app.shows("id:worktree-many-session-session-5")).toBe(true);
    expect(app.shows("id:worktree-many-session-session-6")).toBe(false);
    expect(app.shows("id:worktree-many-more")).toBe(true);
    expect(app.texts()).toContain("~/project/worktrees/worktree-many");
  });

  test("passes the chosen branch, keep and discard options with every linked session ID", async () => {
    const app = await openUnit(unit);
    const request = sessionDialogInput(sessionDialogCase());
    if (!request?.worktree) throw new Error("Missing worktree fixture");
    for (const [id, name] of [["keep", "Keep sessions in the project"], ["local", "Delete local branch"], ["remote", "Delete remote branch"]]) {
      const option = `${worktree}-${id}`;
      expect(app.accessibility(option)).toMatchObject({ role: "button", name, pressed: "false", disabled: false });
      await app.press(option);
      expect(app.accessibility(option)?.pressed).toBe("true");
    }
    await app.press(`${worktree}-confirm`);
    expect(probeCount(app, `confirm:${JSON.stringify({
      mode: "worktree",
      sessionIds: request.sessions.map(({ id }) => id),
      worktree: request.worktree,
      deleteLocalBranch: true,
      deleteRemoteBranch: true,
      keepSessions: true,
      discardChanges: true,
    })}`)).toBe(1);
    expect(app.shows(worktree)).toBe(false);
  });

  test("checking blocks confirmation, whereas a failed check offers Delete anyway", async () => {
    const checking = await openUnit("session-dialogs-worktree-checking");
    const disabled = "id:worktree-checking-confirm";
    expect(checking.accessibility(disabled)).toMatchObject({ role: "button", name: "Delete worktree", disabled: true });
    await expect(checking.press(disabled)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(checking.shows("id:worktree-checking")).toBe(true);
    expect(checking.enabled("id:worktree-checking-cancel")).toBe(true);

    const failed = await openUnit("session-dialogs-worktree-failed");
    expect(failed.accessibility("id:worktree-failed-confirm")).toMatchObject({ name: "Delete anyway", disabled: false });
    expect(failed.shows("id:worktree-failed-worktree")).toBe(true);
  });

  test("no remote branch option is exposed without an upstream; protected branches have neither branch option", async () => {
    const local = await openUnit("session-dialogs-worktree-one");
    expect(local.shows("id:worktree-one-local")).toBe(true);
    expect(local.shows("id:worktree-one-remote")).toBe(false);
    expect(local.texts()).toContain("Remote branch info unavailable");

    const protectedBranch = await openUnit("session-dialogs-worktree-empty");
    expect(protectedBranch.shows("id:worktree-empty-local")).toBe(false);
    expect(protectedBranch.shows("id:worktree-empty-remote")).toBe(false);
    expect(protectedBranch.shows("id:worktree-empty-sessions")).toBe(false);
  });

  test("Never ask updates the preference, and Escape dismisses without deleting", async () => {
    const app = await openUnit("session-dialogs-session-one");
    const neverAsk = "id:session-one-never-ask";
    expect(app.accessibility(neverAsk)).toMatchObject({ role: "button", name: "Never ask", pressed: "false" });
    await app.press(neverAsk);
    expect(app.accessibility(neverAsk)?.pressed).toBe("true");
    expect(probeCount(app, "ask:false")).toBe(1);
    await app.keyboard.press("escape");
    expect(app.shows("id:session-one")).toBe(false);
    expect(probeCount(app, "close:session-one")).toBe(1);
    expect(probeCount(app, 'confirm:{"mode":"session","sessionIds":["session-1"]}')).toBe(0);
  });

  test("pending session deletion disables dismissal; failure leaves the confirmation open", async () => {
    const pending = await openUnit("session-dialogs-session-many", {}, { pending: "true" });
    await pending.press("id:session-many-confirm");
    expect(pending.accessibility("id:session-many-confirm")).toMatchObject({ name: "Deleting…", disabled: true });
    expect(pending.enabled("id:session-many-cancel")).toBe(false);
    await pending.keyboard.press("escape");
    expect(pending.shows("id:session-many")).toBe(true);
    expect(probeCount(pending, "close:session-many")).toBe(0);

    const failure = await openUnit("session-dialogs-session-many-date", {}, { result: "failed" });
    await failure.press("id:session-many-date-confirm");
    expect(failure.shows("id:session-many-date")).toBe(true);
    expect(failure.enabled("id:session-many-date-confirm")).toBe(true);
    expect(probeCount(failure, 'confirm:{"mode":"session","sessionIds":["session-1","session-2","session-3","session-4","session-5","session-6"],"dateLabel":"Nov 16"}')).toBe(1);
  });
});
