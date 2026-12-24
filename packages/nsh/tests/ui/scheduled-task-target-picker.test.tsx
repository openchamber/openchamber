import { expectReactBox, withoutTriggerSheen } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { scheduledTaskTargetPickerStates } from "../../src/ui/scheduled-task-target-picker.states";
import reactDark from "../../units/scheduled-task-target-picker/react.dark.layout.json";
import reactLight from "../../units/scheduled-task-target-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const target = (id: string) => `id:target-${id}`;
const searchLabel = () => t("sessions.scheduledTasks.editor.target.search");
const desktopSearch = (owner: string) => `${target(`${owner}-command-root`)} >> label:${searchLabel()}`;
const option = (owner: string, title: string) => `${target(`${owner}-command-root`)} >> role:option[${title}]`;
const sessions = ["Nightly dependency check", "Weekly release notes", "Triage new issues"];
const rowIds = ["ses_a", "ses_b", "ses_c"];

function expectHighlight(app: App, index: number) {
  const highlighted = rowIds.filter((id) => app.viewStyle(target(`empty-command-${id}`))?.backgroundColor);
  expect(highlighted).toEqual([rowIds[index]]);
}

describe("ScheduledTaskTargetPicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", withoutTriggerSheen(reactDark)]] as const) {
    test(`every trigger is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("scheduled-task-target-picker", { colorScheme: scheme });
      for (const { id } of scheduledTaskTargetPickerStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const label = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-label`);
        expect(expected).toBeDefined();
        expect(label?.text).toBeTruthy();
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
        expect(app.accessibility(`id:${id}`)?.name).toBe(label?.text);
      }
      const trigger = react.nodes.find((node: { testID: string | null }) => node.testID === "target-empty");
      await app.keyboard.press("tab");
      expectReactBox({ id: "target-empty", fill: app.viewStyle(target("empty"))?.backgroundColor ?? null }, {
        id: "target-empty", fill: trigger?.background,
      });
      await app.hover(target("empty"));
      expect(app.viewStyle(target("empty"))?.backgroundColor).not.toBe(trigger?.background);
    });
  }

  test("the trigger names the chosen session, falls back to its id for unknown or blank titles, and otherwise shows the placeholder", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    expect(app.accessibility(target("selected"))?.name).toBe(sessions[1]);
    expect(app.accessibility(target("unknown"))?.name).toBe("ses_gone");
    expect(app.accessibility(target("untitled"))?.name).toBe("ses_blank");
    expect(app.accessibility(target("empty"))?.name).toBe(t("sessions.scheduledTasks.editor.targetSession"));
  });

  test("an Arabic fixture uses React's translated trigger name and renders the RTL session title", async () => {
    const app = await openUnit("scheduled-task-target-picker", {}, { locale: "ar" });
    await app.waitFor(target("empty"));
    expect(app.accessibility(target("empty"))?.name).toBe("الجلسة المستهدفة");
    expect(app.accessibility(target("rtl"))?.name).toBe("ملاحظات الإصدار الأسبوعية");
  });

  test("on desktop the trigger is a closed button that opens the list", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    expect(app.accessibility(target("empty"))).toMatchObject({
      role: "button", name: t("sessions.scheduledTasks.editor.targetSession"), disabled: false, expanded: false,
    });
    await app.press("id:target-empty");
    await app.waitFor("id:target-empty-command-ses_a");
    expect(app.accessibility("id:target-empty")?.expanded).toBe(true);
    expect(app.accessibility("role:menu")?.role).toBe("menu");
    expect(app.accessibility(`${target("empty-command-root")} >> role:listbox`)?.role).toBe("listbox");
    expect(app.accessibility(`${desktopSearch("empty")} >> nth=0`)).toMatchObject({ name: searchLabel(), disabled: false });
    expect(app.value(desktopSearch("empty"))).toBe("");
    for (const name of sessions) {
      expect(app.accessibility(option("empty", name))).toMatchObject({ role: "option", name, disabled: false });
    }
  });

  test("on a phone the trigger is a closed button that opens the sheet", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    const title = t("sessions.scheduledTasks.editor.targetSession");
    expect(app.accessibility(target("mobile"))).toMatchObject({ role: "button", name: title, disabled: false, expanded: false });
    await app.press("id:target-mobile");
    await app.waitFor("id:target-mobile-row-ses_a");
    expect(app.accessibility("role:dialog")).toMatchObject({ role: "dialog", name: title });
    expect(app.accessibility("id:panel-close")).toMatchObject({
      role: "button", name: t("dialog.common.actions.close"), disabled: false,
    });
    const search = `${target("mobile-search")} >> label:${searchLabel()}`;
    expect(app.accessibility(search)).toMatchObject({ name: searchLabel(), disabled: false });
    expect(app.value(search)).toBe("");
    expect(app.accessibility(target("mobile-row-ses_c"))).toMatchObject({ role: "button", name: sessions[2], disabled: false });
    expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.target.keepTyping"));
    await app.press("id:target-mobile-row-ses_c");
    expect(probeCount(app, "target-mobile:select:ses_c")).toBe(1);
    await app.waitFor("role:dialog", { state: "gone" });
    expect(app.accessibility(target("mobile"))).toMatchObject({ name: sessions[2], expanded: false });
  });

  test("choosing a row reports it once and closes the list", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press("id:target-empty");
    await app.waitFor("id:target-empty-command-ses_b");
    await app.press("id:target-empty-command-ses_b");
    expect(probeCount(app, "target-empty:select:ses_b")).toBe(1);
    await app.waitFor("id:target-empty-command-ses_b", { state: "gone" });
    expect(app.accessibility(target("empty"))).toMatchObject({ name: sessions[1], expanded: false });
  });

  test("the chosen session leads the list with a check", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press("id:target-selected");
    await app.waitFor("id:target-selected-row-ses_b-check");
    const first = app.layout("id:target-selected-command-ses_b");
    const second = app.layout("id:target-selected-command-ses_a");
    expect((first?.y ?? 0) < (second?.y ?? 0)).toBe(true);
    expect(app.shows("id:target-selected-row-ses_a-check")).toBe(false);
    expect(app.count(target("selected-command-ses_b"))).toBe(1);
    await app.type(desktopSearch("selected"), "lint");
    await app.waitFor(target("selected-command-empty"));
    expect(app.count(target("selected-command-ses_b"))).toBe(0);
  });

  test("a saved target without a title still has a selectable row named by its ID", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    for (const [owner, id] of [["unknown", "ses_gone"], ["untitled", "ses_blank"]] as const) {
      await app.press(target(owner));
      await app.waitFor(target(`${owner}-row-${id}-check`));
      expect(app.accessibility(option(owner, id))).toMatchObject({ name: id, disabled: false });
      await app.keyboard.press("escape");
      await app.waitFor(target(`${owner}-command-root`), { state: "gone" });
    }
  });

  test("Ctrl+N/P move the highlight once per press and Return chooses it", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press("id:target-empty");
    await app.waitFor("id:target-empty-command-ses_a");
    expectHighlight(app, 0);
    for (const [key, index] of [["ctrl+n", 1], ["ctrl+n", 2], ["ctrl+p", 1]] as const) {
      await app.keyboard.press(key);
      expectHighlight(app, index);
    }
    await app.keyboard.press("return");
    expect(probeCount(app, "target-empty:select:ses_b")).toBe(1);
  });

  test("keyboard opening focuses search, Escape dismisses a nonempty query, and focus returns to the trigger", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.waitFor("id:target-empty-command-ses_a");
    await app.keyboard.press("down");
    expectHighlight(app, 1);
    await app.keyboard.press("up");
    expectHighlight(app, 0);
    await app.keyboard.press("z");
    expect(app.value(desktopSearch("empty"))).toBe("z");
    await app.keyboard.press("escape");
    await app.waitFor(target("empty-command-root"), { state: "gone" });
    for (const id of ["ses_a", "ses_b", "ses_c"]) expect(probeCount(app, `target-empty:select:${id}`)).toBe(0);
    await app.keyboard.press("return");
    await app.waitFor(target("empty-command-ses_a"));
    expect(app.value(desktopSearch("empty"))).toBe("");
  });

  for (const key of ["space", "down"]) {
    test(`${key} opens the focused desktop trigger`, async () => {
      const app = await openUnit("scheduled-task-target-picker");
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      await app.waitFor(target("empty-command-ses_a"));
      expect(app.accessibility(target("empty"))?.expanded).toBe(true);
    });
  }

  test("hovering a desktop option moves the highlight without selecting it", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press(target("empty"));
    await app.waitFor(target("empty-command-ses_b"));
    await app.hover(target("empty-command-ses_b"));
    expectHighlight(app, 1);
    expect(probeCount(app, "target-empty:select:ses_b")).toBe(0);
  });

  test("loading, a failed load and an empty list each say so", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    for (const [id, key] of [
      ["target-loading", "common.loading"],
      ["target-error", "sessions.scheduledTasks.editor.targetLoadFailed"],
      ["target-none", "sessions.scheduledTasks.editor.target.empty"],
    ] as const) {
      await app.press(`id:${id}`);
      await app.waitFor(`id:${id}-command-empty`);
      expect(app.texts()).toContain(t(key));
      expect(app.count(`id:${id}-command-ses_a`)).toBe(0);
      expect(app.count(`id:${id}-more`)).toBe(0);
      await app.keyboard.press("escape");
      await app.waitFor(`id:${id}-command-empty`, { state: "gone" });
    }
  });

  test("hidden subagents ask to keep typing, and a query finds one under its parent", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press("id:target-more");
    await app.waitFor("id:target-more-more");
    expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.target.keepTyping"));
    expect(app.shows("id:target-more-command-ses_d")).toBe(false);
    await app.type("id:target-more-command-root", "lint");
    await app.waitFor("id:target-more-row-ses_d-subagent");
    expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.target.subagentOf", { parent: "Nightly dependency check" }));
    expect(app.count(target("more-more"))).toBe(0);
    expect(app.accessibility(option("more", `Fix lint findings ${t("sessions.scheduledTasks.editor.target.subagentOf", { parent: sessions[0] })}`))?.disabled).toBe(false);
  });

  test("a query that matches nothing says so", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press("id:target-empty");
    await app.waitFor("id:target-empty-command-ses_a");
    await app.type("id:target-empty-command-root", "z");
    await app.waitFor("id:target-empty-command-empty");
    expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.target.noMatch"));
    await app.keyboard.press("return");
    for (const id of ["ses_a", "ses_b", "ses_c"]) expect(probeCount(app, `target-empty:select:${id}`)).toBe(0);
  });

  test("a list of only subagents shows the hint, then a match with no known parent uses the generic label", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press(target("orphan"));
    await app.waitFor(target("orphan-more"));
    expect(app.texts()).not.toContain(t("sessions.scheduledTasks.editor.target.empty"));
    await app.type(target("orphan-command-root"), "retry");
    await app.waitFor(target("orphan-row-ses_orphan-subagent"));
    expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.target.subagent"));
  });

  test("the picker preserves the caller's pinned and lifecycle ordering", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press(target("ordered"));
    await app.waitFor(target("ordered-command-ses_order_c"));
    const positions = ["ses_order_c", "ses_order_b", "ses_order_a"].map((id) => app.layout(target(`ordered-command-${id}`))?.y);
    expect(positions.every((y) => y !== undefined)).toBe(true);
    expect(positions.map((y) => y ?? 0)).toEqual(positions.map((y) => y ?? 0).sort((a, b) => a - b));
  });

  test("an unavailable selected session remains visible on mobile, and close does not select", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    await app.press(target("mobile-selected"));
    await app.waitFor(target("mobile-selected-row-ses_d"));
    expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.target.subagentOf", { parent: sessions[0] }));
    await app.press("id:panel-close");
    await app.waitFor("role:dialog", { state: "gone" });
    expect(probeCount(app, "target-mobile-selected:select:ses_d")).toBe(0);
  });

  test("the phone sheet shows all status states and search does not turn Enter into a row choice", async () => {
    const app = await openUnit("scheduled-task-target-picker");
    for (const [state, key] of [
      ["loading", "common.loading"],
      ["error", "sessions.scheduledTasks.editor.targetLoadFailed"],
      ["none", "sessions.scheduledTasks.editor.target.empty"],
    ] as const) {
      await app.press(target(`mobile-${state}`));
      await app.waitFor(target(`mobile-${state}-status`));
      expect(app.texts()).toContain(t(key));
      expect(app.count(target(`mobile-${state}-row-ses_a`))).toBe(0);
      await app.press("id:panel-close");
      await app.waitFor("role:dialog", { state: "gone" });
    }
    await app.press(target("mobile"));
    await app.type(target("mobile-search"), "lint");
    await app.waitFor(target("mobile-row-ses_d"));
    await app.keyboard.press("return");
    expect(probeCount(app, "target-mobile:select:ses_d")).toBe(0);
    await app.clear(`${target("mobile-search")} >> label:${searchLabel()}`);
    await app.type(target("mobile-search"), "z");
    expect(app.texts()).toContain(t("sessions.scheduledTasks.editor.target.noMatch"));
    await app.keyboard.press("escape");
    await app.waitFor("role:dialog", { state: "gone" });
  });
});
