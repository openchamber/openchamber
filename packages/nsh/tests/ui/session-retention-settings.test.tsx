import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { retentionStateId, sessionRetentionSettingsStates } from "../../src/ui/session-retention-settings.states";
import interactions from "../../units/session-retention-settings/interactions.json";
import reactDark from "../../units/session-retention-settings/react.dark.layout.json";
import reactLight from "../../units/session-retention-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills, type ReferenceNode } from "../helpers/reference-a";

const unit = "session-retention-settings";
const selector = (state: string, part: string) => `id:${retentionStateId(state)}-${part}`;
const openCase = (name: string) => openUnit(unit, {}, { case: retentionStateId(name), locale: "en" });
const calls = (app: App, state: string, part: string, value: string | number | boolean | null) =>
  probeCount(app, `${retentionStateId(state)}:${part}:${value}`);
const keyboardKey = (key: string) => key === " " ? "space" : key === "Enter" ? "return" : key.toLowerCase();

type Step = { press?: string; hover?: string; key?: string; type?: string; text?: string; waitFor?: string };

async function play(name: string) {
  const interaction = interactions.find(({ id }) => id === retentionStateId(name));
  if (!interaction) throw new Error(`Unknown retention interaction: ${name}`);
  const app = await openUnit(unit, {}, { case: interaction.from, locale: "en" });
  const steps: Step[] = interaction.steps;
  for (const step of steps) {
    if (step.press !== undefined) await app.press(`id:${step.press}`);
    else if (step.hover !== undefined) await app.hover(`id:${step.hover}`);
    else if (step.key !== undefined) await app.keyboard.press(keyboardKey(step.key));
    else if (step.type !== undefined && step.text !== undefined) await app.type(`id:${step.type}`, step.text);
    else if (step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
    else throw new Error(`Unknown retention step in ${name}`);
  }
  return app;
}

describe("SessionRetentionSettings", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights and fills in every state, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, height: 1100 });
      await app.waitFor(`id:${retentionStateId("base")}`);
      for (const { id } of sessionRetentionSettingsStates) {
        for (const part of ["", "-frame", "-target", "-period", "-action", "-manual", "-eligible"]) {
          expect(reference.nodes.some((node: ReferenceNode) => node.testID === id + part)).toBe(true);
        }
      }
      expectHeightsAndFills(app, reference);
    });
  }

  test("shows the translated texts captured by React", async () => {
    const app = await openUnit(unit, { height: 1100 });
    await app.waitFor(`id:${retentionStateId("base")}`);
    const expected = reactLight.nodes
      .map((node: ReferenceNode & { text?: string }) => node.text)
      .filter((text: string | undefined) => Boolean(text));
    expect(expected).toContain("الاحتفاظ بالجلسات");
    for (const text of expected) expect(app.texts()).toContain(text);
  });

  test("explains the actual time basis and action across target changes", async () => {
    const archiveHint = "Counts the retention period from the session's last activity. Expired sessions are archived.";
    const deleteHint = "Counts the retention period from the session's last activity. Expired sessions are deleted.";
    const archivedHint = "Counts the retention period from archiving. Expired sessions are deleted.";
    const archive = await play("target-archive-hint");
    expect(archive.texts()).toContain(archiveHint);
    const deletion = await play("target-delete-hint");
    expect(deletion.texts()).toContain(deleteHint);
    expect(calls(deletion, "base", "sessionRetentionAction", "delete")).toBe(1);
    expect(deletion.accessibility(selector("base", "delete"))?.pressed).toBe("true");
    const archived = await play("target-archived-hint");
    expect(archived.texts()).toContain(archivedHint);
    expect(calls(archived, "base", "sessionRetentionOnlyArchived", true)).toBe(1);
    expect(archived.accessibility(selector("base", "archive"))?.disabled).toBe(true);
    expect(archived.accessibility(selector("base", "delete"))?.pressed).toBe("true");
    const restored = await play("return-to-archive");
    expect(restored.texts()).toContain(archiveHint);
    expect(calls(restored, "archived", "sessionRetentionOnlyArchived", false)).toBe(1);
    expect(calls(restored, "archived", "sessionRetentionAction", "archive")).toBe(1);
  });

  test("shows In work only while the feature is on, and keeps it visible but disabled for archived sessions", async () => {
    const hidden = await openCase("error");
    expect(hidden.count(selector("error", "include-in-work"))).toBe(0);
    const archived = await openCase("archived");
    const checkbox = selector("archived", "include-in-work-checkbox");
    expect(archived.accessibility(checkbox)).toMatchObject({
      role: "checkbox", name: "Include sessions in In work", checked: "true", disabled: true,
    });
    await expect(archived.press(checkbox)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(archived, "archived", "sessionRetentionIncludeInWork", false)).toBe(0);
    const enabled = await play("work-toggle");
    expect(enabled.accessibility(selector("base", "include-in-work-checkbox"))?.checked).toBe("true");
    expect(calls(enabled, "base", "sessionRetentionIncludeInWork", true)).toBe(1);
  });

  test("Space on the checkbox and Enter on the row toggle once each", async () => {
    for (const name of ["deletion-row-press", "deletion-row-keyboard", "checkbox-keyboard"]) {
      const app = await play(name);
      expect(app.accessibility(selector("base", "deletion-dialog-checkbox"))?.checked).toBe("false");
      expect(calls(app, "base", "showDeletionDialog", false)).toBe(1);
      expect(calls(app, "base", "showDeletionDialog", true)).toBe(0);
    }
  });

  test("restarts the retention clock only when enabling automatic cleanup", async () => {
    const enabled = await play("auto-enable");
    expect(enabled.accessibility(selector("base", "auto-cleanup-checkbox"))?.checked).toBe("true");
    expect(calls(enabled, "base", "resetRetentionClock", true)).toBe(1);
    expect(calls(enabled, "base", "autoDeleteLastRunAt", null)).toBe(1);
    expect(calls(enabled, "base", "autoDeleteEnabled", true)).toBe(1);
    const disabled = await play("auto-disable");
    expect(disabled.accessibility(selector("loading", "auto-cleanup-checkbox"))?.checked).toBe("false");
    expect(calls(disabled, "loading", "autoDeleteEnabled", false)).toBe(1);
    expect(calls(disabled, "loading", "resetRetentionClock", true)).toBe(0);
    expect(calls(disabled, "loading", "autoDeleteLastRunAt", null)).toBe(0);
  });

  test("opens the full hint by press, hover, or keyboard and dismisses it on Escape", async () => {
    const clicked = await play("section-hint");
    expect(clicked.shows(selector("rtl", "section-info-popup"))).toBe(true);
    const hovered = await play("work-hint");
    expect(hovered.texts()).toContain("Sessions in the In work block stay until you mark them done. Turn this on to let them expire like any other session. Pinned sessions always stay.");
    const focused = await play("hint-focus");
    expect(focused.accessibility(selector("base", "section-info"))?.expanded).toBe(true);
    const dismissed = await play("hint-dismiss");
    await dismissed.waitFor(selector("base", "section-info-popup"), { state: "gone" });
    expect(dismissed.accessibility(selector("base", "section-info"))?.expanded).toBe(false);
  });

  test("uses one callback per step or reset and clamps edits to the valid range", async () => {
    const stepped = await play("step-down");
    expect(calls(stepped, "base", "autoDeleteAfterDays", 29)).toBe(1);
    expect(stepped.value(selector("base", "days-field"))).toBe("29");
    const mobile = await play("mobile-step-up");
    expect(calls(mobile, "mobile", "autoDeleteAfterDays", 2)).toBe(1);
    expect(mobile.shows(`id:${retentionStateId("mobile")}-days-value`)).toBe(true);
    const edited = await play("period-edit");
    expect(calls(edited, "base", "autoDeleteAfterDays", 365)).toBeGreaterThan(0);
    expect(edited.value(selector("base", "days-field"))).toBe("365");
    expect(edited.accessibility(selector("base", "days-increase"))?.disabled).toBe(true);
    const reset = await play("period-reset");
    expect(calls(reset, "delete", "autoDeleteAfterDays", 30)).toBe(1);
    expect(reset.value(selector("delete", "days-field"))).toBe("30");
    expect(reset.accessibility(selector("delete", "reset"))?.disabled).toBe(true);
    const keyboardReset = await play("keyboard-reset");
    expect(calls(keyboardReset, "base", "autoDeleteAfterDays", 30)).toBe(1);
    expect(keyboardReset.value(selector("base", "days-field"))).toBe("30");
  });

  test("does not run disabled actions, targets, reset, or step buttons", async () => {
    const running = await openCase("running");
    for (const part of ["cleanup", "archived", "unarchived", "reset"]) {
      expect(running.accessibility(selector("running", part))?.disabled).toBe(true);
      await expect(running.press(selector("running", part))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    }
    expect(calls(running, "running", "runCleanup", true)).toBe(0);
    expect(calls(running, "running", "sessionRetentionOnlyArchived", true)).toBe(0);
    expect(calls(running, "running", "sessionRetentionOnlyArchived", false)).toBe(0);
    expect(calls(running, "running", "autoDeleteAfterDays", 30)).toBe(0);

    const archived = await openCase("archived");
    await expect(archived.press(selector("archived", "archive"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(archived, "archived", "sessionRetentionAction", "archive")).toBe(0);

    const loading = await openCase("loading");
    await expect(loading.press(selector("loading", "days-decrease"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(loading, "loading", "autoDeleteAfterDays", 1)).toBe(0);

    const error = await openCase("error");
    await expect(error.press(selector("error", "days-increase"))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(calls(error, "error", "autoDeleteAfterDays", 365)).toBe(0);
  });

  test("forces cleanup once and reports empty, partial, skipped, and rejected results", async () => {
    const empty = await play("run-empty");
    await empty.waitFor("text:No sessions eligible for archiving");
    expect(calls(empty, "base", "runCleanup", true)).toBe(1);
    const emptyDelete = await play("run-delete-empty");
    await emptyDelete.waitFor("text:No sessions eligible for deletion");
    expect(calls(emptyDelete, "archived", "runCleanup", true)).toBe(1);
    const partial = await play("run-partial");
    await partial.waitFor("text:Deleted 2 session(s)");
    await partial.waitFor("text:Failed to delete 1 session(s)");
    expect(calls(partial, "delete", "runCleanup", true)).toBe(1);
    const partialArchive = await play("run-archive-partial");
    await partialArchive.waitFor("text:Archived 2 session(s)");
    await partialArchive.waitFor("text:Failed to archive 1 session(s)");
    expect(calls(partialArchive, "rtl", "runCleanup", true)).toBe(1);
    const failure = await play("run-rejected");
    await failure.waitFor("id:session-retention-settings-toast-1 >> text:Could not refresh sessions.");
    expect(calls(failure, "error", "runCleanup", true)).toBe(1);
    const skipped = await play("run-skipped");
    expect(skipped.texts()).not.toContain("No sessions eligible for archiving");
    expect(calls(skipped, "loading", "runCleanup", true)).toBe(1);
  });

  test("names every control and exposes the selected target and action", async () => {
    const app = await openCase("base");
    const names = [
      ["section-info", "button", "More information"],
      ["deletion-dialog-checkbox", "checkbox", "Show deletion dialog"],
      ["auto-cleanup-checkbox", "checkbox", "Enable auto-cleanup"],
      ["include-in-work-checkbox", "checkbox", "Include sessions in In work"],
      ["include-in-work-info", "button", "More information"],
      ["target-info", "button", "More information"],
      ["unarchived", "button", "Unarchived sessions"],
      ["archived", "button", "Archived sessions"],
      ["days-decrease", "button", "Decrease value"],
      ["days-increase", "button", "Increase value"],
      ["reset", "button", "Reset retention period"],
      ["archive", "button", "Archive"],
      ["delete", "button", "Delete"],
      ["cleanup", "button", "Run cleanup now"],
    ];
    for (const [part, role, name] of names) {
      expect(app.accessibility(selector("base", part))).toMatchObject({ role, name });
    }
    expect(app.accessibility(selector("base", "days-field"))?.name).toBe("Retention period in days");
    expect(app.accessibility(selector("base", "targets"))).toMatchObject({ role: "group", name: "Applies to" });
    expect(app.accessibility(selector("base", "actions"))?.role).toBe("group");
    expect(app.accessibility(selector("base", "unarchived"))?.pressed).toBe("true");
    expect(app.accessibility(selector("base", "archived"))?.pressed).toBe("false");
    expect(app.accessibility(selector("base", "archive"))?.pressed).toBe("true");
    expect(app.accessibility(selector("base", "delete"))?.pressed).toBe("false");
  });

  test("distinguishes preview loading, an error, a running cleanup, and a count of zero", async () => {
    for (const [state, text] of [
      ["loading", "Loading sessions…"],
      ["error", "Could not refresh sessions."],
      ["base", "Eligible for archiving right now: 0"],
      ["delete", "Eligible for deletion right now: 3"],
    ]) {
      const app = await openCase(state);
      expect(app.texts()).toContain(text);
    }
    const running = await openCase("running");
    expect(running.accessibility(selector("running", "cleanup"))).toMatchObject({
      role: "button", name: "Cleaning up...", disabled: true,
    });
  });
});
