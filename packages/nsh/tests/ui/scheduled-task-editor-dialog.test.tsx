import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { promptListAt } from "../../src/ui/scheduled-task-prompt-lists";
import { scheduledTaskEditorDialogStates } from "../../src/ui/scheduled-task-editor-dialog.states";
import reactDark from "../../units/scheduled-task-editor-dialog/react.dark.layout.json";
import reactLight from "../../units/scheduled-task-editor-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const PARTS = ["", "-title", "-name", "-prompt", "-footer", "-auto-accept", "-cancel", "-save"];

const open = (state: string) => openUnit("scheduled-task-editor-dialog", {}, { state });

describe("ScheduledTaskEditorDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("scheduled-task-editor-dialog", { colorScheme: scheme });
      for (const part of PARTS) {
        const id = `sched-daily${part}`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const box = part === "-prompt" ? `id:${id}-field` : `id:${id}`;
        expectReactBox({ id, height: app.layout(box)?.height, fill: app.viewStyle(box)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("scheduled-task-editor-dialog");
    expectReactTexts(app, reactLight.nodes, ["Close", t("sessions.scheduledTasks.editor.description")]);
  });

  test("every state opens with the edit title", async () => {
    for (const state of scheduledTaskEditorDialogStates) {
      const app = await open(state.id);
      expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.title.edit"));
    }
  });

  test("the goal toggle shows the token budget, and a set budget keeps its value", async () => {
    const app = await open("sched-daily");
    expect(app.count("id:sched-daily-goal-budget")).toBe(0);
    await app.press("id:sched-daily-goal");
    expect(app.accessibility("id:sched-daily-goal")?.pressed).toBe("true");
    expect(app.count("id:sched-daily-goal-budget")).toBe(1);
    const goal = await open("sched-goal");
    expect(goal.count("id:sched-goal-goal-budget-value")).toBe(1);
    expect(goal.accessibility("id:sched-goal-auto-accept")?.pressed).toBe("true");
  });

  test("an existing-session task hides the auto-accept and goal toggles and shows the project picker", async () => {
    const app = await open("sched-existing");
    expect(app.count("id:sched-existing-auto-accept")).toBe(0);
    expect(app.count("id:sched-existing-goal")).toBe(0);
    expect(app.count("id:sched-existing-project")).toBe(1);
  });

  for (const [state, first, option] of [["sched-daily", "session-mode", "existing"], ["sched-existing", "project", "proj-docs"]] as const) {
    test(`${state} opens with the keyboard on its first select, ${first}`, async () => {
      const app = await open(state);
      const resting = app.viewStyle(`id:${state}-timezone`)?.backgroundColor;
      await app.waitUntil(() => app.viewStyle(`id:${state}-${first}`)?.backgroundColor !== resting);
      await app.keyboard.press("space");
      await app.waitFor(`id:${state}-${first}-item-${option}`);
    });
  }

  test("a select keeps the keyboard after its choice draws the form again", async () => {
    const app = await open("sched-daily");
    const fill = () => app.viewStyle("id:sched-daily-session-mode")?.backgroundColor;
    const resting = app.viewStyle("id:sched-daily-timezone")?.backgroundColor;
    await app.waitUntil(() => fill() !== resting);
    await app.keyboard.press("space");
    await app.waitFor("id:sched-daily-session-mode-item-existing");
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.count("id:sched-daily-goal") === 0 && app.count("id:sched-daily-session-mode-item-existing") === 0);
    expect(fill()).not.toBe(resting);
    await app.keyboard.press("space");
    await app.waitFor("id:sched-daily-session-mode-item-new");
  });

  test("the name keeps the keyboard while every letter changes the draft", async () => {
    const app = await open("sched-daily");
    const fill = (id: string) => app.viewStyle(`id:sched-daily-${id}`)?.backgroundColor;
    await app.waitUntil(() => fill("session-mode") !== fill("timezone"));
    await app.type("id:sched-daily-name >> label:Task name", "Two");
    await app.keyboard.press("tab");
    expect(fill("schedule-kind")).not.toBe(fill("timezone"));
  });

  test("Tab stops on a weekday's name after its checkbox, as on React's button", async () => {
    const app = await open("sched-weekly");
    const checked = (day: number) => app.accessibility(`id:sched-weekly-weekday-${day}`)?.checked;
    expect([checked(1), checked(2)]).toEqual(["true", "false"]);
    await app.waitUntil(() => app.viewStyle("id:sched-weekly-session-mode")?.backgroundColor !== app.viewStyle("id:sched-weekly-timezone")?.backgroundColor);
    for (const key of ["tab", "tab", "tab", "space", "tab", "tab", "space"]) await app.keyboard.press(key);
    expect([checked(1), checked(2)]).toEqual(["false", "true"]);
  });

  test("Tab skips the text beside the worktree checkbox", async () => {
    const app = await open("sched-once");
    const checked = (id: string) => app.accessibility(`id:sched-once-${id}`)?.checked;
    await app.waitUntil(() => app.viewStyle("id:sched-once-session-mode")?.backgroundColor !== app.viewStyle("id:sched-once-timezone")?.backgroundColor);
    for (const key of ["tab", "tab", "tab", "tab", "tab", "tab", "tab", "tab", "space"]) await app.keyboard.press(key);
    expect([checked("worktree-toggle"), checked("use-defaults")]).toEqual(["true", "true"]);
    for (const key of ["space", "tab", "space"]) await app.keyboard.press(key);
    expect([checked("worktree-toggle"), checked("use-defaults")]).toEqual(["false", "false"]);
  });

  test("the name stops at 80 characters in the field too", async () => {
    const app = await open("sched-daily");
    await app.type("id:sched-daily-name >> label:Task name", "n".repeat(90));
    expect(app.value("id:sched-daily-name >> label:Task name")).toBe(`Nightly triage${"n".repeat(66)}`);
  });

  test("weekly shows the weekdays, once hides the times, cron flags an invalid expression", async () => {
    expect((await open("sched-weekly")).count("id:sched-weekly-weekdays")).toBe(1);
    expect((await open("sched-once")).count("id:sched-once-add-time")).toBe(0);
    expect((await open("sched-cron")).count("id:sched-cron-cron-invalid")).toBe(1);
  });

  test("using defaults replaces the model fields with the hint", async () => {
    const app = await open("sched-once");
    expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.useDefaults.hint"));
  });

  test("save runs once and closes; cancel closes", async () => {
    const app = await open("sched-daily");
    await app.press("id:sched-daily-save");
    await app.waitUntil(() => probeCount(app, "sched-daily-saved") === 1);
    expect(probeCount(app, "sched-daily-closed")).toBe(1);
    const other = await open("sched-rtl");
    await other.press("id:sched-rtl-cancel");
    expect(probeCount(other, "sched-rtl-closed")).toBe(1);
  });

  test("in a narrow window the dialog takes 90% of the window, as React's 90vw", async () => {
    const app = await openUnit("scheduled-task-editor-dialog", { width: 420, height: 1000 }, { state: "sched-daily" });
    expect(Math.round(app.layout("id:sched-daily")?.width ?? 0)).toBe(378);
  });

  test("the Enabled checkbox is centered on the footer's buttons", async () => {
    const app = await open("sched-daily");
    const middle = (id: string) => {
      const box = app.layout(`id:${id}`);
      return (box?.y ?? Number.NaN) + (box?.height ?? Number.NaN) / 2;
    };
    expect(Math.abs(middle("sched-daily-enabled") - middle("sched-daily-save"))).toBeLessThan(1);
  });

  for (const [state, field, start] of [
    ["sched-daily", "name", "Nightly triage"],
    ["sched-cron", "cron", "not a cron"],
    ["sched-daily", "prompt-field", "Triage the new issues and label them."],
    ["sched-mobile", "name", "Nightly triage"],
  ] as const) {
    test(`${state}: letters typed one by one into ${field} all stay, with the focus`, async () => {
      const app = await open(state);
      const input = `id:${state}-${field}`;
      await app.type(input, "a");
      for (const key of ["b", "c", "d"]) await app.keyboard.press(key);
      expect(app.value(input)).toBe(`${start}abcd`);
    });
  }

  test("digits typed into the goal budget stay in the focused field", async () => {
    const app = await open("sched-goal");
    await app.type("id:sched-goal-goal-budget-value-field", "1");
    await app.keyboard.press("2");
    expect(app.value("id:sched-goal-goal-budget-value-field")).toBe("30000012");
  });

  test("typing an hour moves on to the minutes and keeps both", async () => {
    const app = await open("sched-daily");
    await app.type("id:sched-daily-time-0-hour", "");
    for (const key of ["1", "1", "4", "5"]) await app.keyboard.press(key);
    expect(app.value("id:sched-daily-time-0-hour")).toBe("11");
    expect(app.value("id:sched-daily-time-0-minute")).toBe("45");
  });

  test("a prompt list opens for the word before the caret", () => {
    expect(promptListAt("fix @re now", 7, true)).toEqual({ kind: "mention", query: "re" });
    expect(promptListAt("fix #re now", 7, true)).toEqual({ kind: "snippet", query: "re" });
    expect(promptListAt("fix #re now", 7, false)).toBe(null);
    expect(promptListAt("fix @re now", 11, true)).toBe(null);
    expect(promptListAt("a@re", 4, true)).toBe(null);
    expect(promptListAt("/review", 3, true)).toEqual({ kind: "command", query: "review" });
    expect(promptListAt("/review all", 3, true)).toBe(null);
    expect(promptListAt("/review\nnow", 11, true)).toBe(null);
  });

  const PROMPT = "id:sched-daily-prompt-field";
  const list = (part: string) => `id:sched-daily-prompt-${part}`;

  test("the open prompt list takes the arrows and Enter, and the prompt keeps the keyboard", async () => {
    const app = await open("sched-daily");
    await app.type(PROMPT, " @");
    await app.waitFor(list("mentions-row-1"));
    await app.keyboard.press("down");
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.count(list("mentions")) === 0);
    expect(app.value(PROMPT)?.endsWith("@general ")).toBe(true);
    await app.keyboard.press("x");
    expect(app.value(PROMPT)?.endsWith("@general x")).toBe(true);
  });

  test("Tab picks a snippet, and Enter without one starts a new line", async () => {
    const app = await open("sched-daily");
    await app.type(PROMPT, " #re");
    await app.waitFor(list("snippets-snippet-0"));
    await app.keyboard.press("tab");
    await app.waitUntil(() => app.count(list("snippets")) === 0);
    expect(app.value(PROMPT)?.endsWith("#release-note ")).toBe(true);
    await app.type(PROMPT, "#zz");
    await app.waitFor(list("snippets-action-create"));
    await app.keyboard.press("enter");
    await app.waitUntil(() => app.count(list("snippets")) === 0);
    expect(app.value(PROMPT)?.endsWith("#zz\n")).toBe(true);
  });

  test("a slash lists the commands above the prompt", async () => {
    const app = await open("sched-command");
    await app.type("id:sched-command-prompt-field", "/re");
    await app.waitFor("id:sched-command-prompt-commands-row-1");
    const box = app.layout("id:sched-command-prompt-commands");
    const field = app.layout("id:sched-command-prompt");
    expect(Math.round((field?.y ?? 0) - (box?.y ?? 0) - (box?.height ?? 0))).toBe(6);
    await app.press("id:sched-command-prompt-commands-row-0");
    await app.waitUntil(() => app.count("id:sched-command-prompt-commands") === 0);
    expect(app.value("id:sched-command-prompt-field")?.endsWith("/review ")).toBe(true);
  });
});
