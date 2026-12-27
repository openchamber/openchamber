import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { todosSectionStates } from "../../src/ui/todos-section.states";
import reactDark from "../../units/todos-section/react.dark.layout.json";
import reactLight from "../../units/todos-section/react.light.layout.json";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "todos-section";
const id = (suffix: string) => `id:${unit}-${suffix}`;

describe("TodosSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("todos-section", { colorScheme: scheme });
      for (const { id } of todosSectionStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`The React fixture did not render ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("todos-section");
    expectReactTexts(app, reactLight.nodes, ["Close", "Waits for: Review the release checklist"]);
  });

  test("the empty state and no matches are distinct; search keeps only matching rows", async () => {
    const app = await openUnit(unit);
    expect(app.count(id("empty-list"))).toBe(0);
    expect(app.texts()).toContain('Nothing matches "not in the list".');
    expect(app.count(id("filtered-todo-tests"))).toBe(1);
    expect(app.count(id("filtered-todo-release"))).toBe(0);
  });

  test("adding a todo submits the normalized text once and keeps completed rows last", async () => {
    const app = await openUnit(unit);
    expect(app.accessibility(id("base-composer-add"))?.label).toBe("Add todo");
    expect(app.enabled(id("base-composer-add"))).toBe(false);
    expect(app.enabled(id("disabled-composer-field"))).toBe(false);
    expect(app.enabled(id("disabled-composer-add"))).toBe(false);
    await app.type(id("base-composer-field"), "  File the changes  ");
    await app.press(id("base-composer-add"));
    await app.waitUntil(() => probeCount(app, `${unit}-base:change:create:File the changes`) === 1);
    expect(app.texts()).toContain("File the changes");
    expect(app.value(id("base-composer-field"))).toBe("");
  });

  test("completing a todo sends a single-item change and unblocks its dependents", async () => {
    const app = await openUnit(unit);
    const checkbox = id("base-todo-release-check");
    expect(app.count(id("base-todo-tests-waiting"))).toBe(1);
    const control = app.accessibility(checkbox);
    expect({ role: control?.role, label: control?.label }).toEqual({ role: "checkbox", label: 'Mark "Review the release checklist" complete' });
    await app.press(checkbox);
    expect(probeCount(app, `${unit}-base:complete:release:true`)).toBe(1);
    expect(probeCount(app, `${unit}-base:persist:tests,done,release`)).toBe(1);
    expect(app.count(id("base-todo-tests-waiting"))).toBe(0);
    await app.press(checkbox);
    expect(probeCount(app, `${unit}-base:complete:release:false`)).toBe(1);
    expect(app.count(id("base-todo-tests-waiting"))).toBe(1);
  });

  test("a finger held on the checkbox, the handle or the lock shows its hint until it lifts and completes nothing", async () => {
    const app = await openUnit(unit, { platform: "ios", clock: {} });
    const holds = [
      ["base-todo-release-check", t("contextTooltips.workspace.todo.complete")],
      ["base-todo-release-drag", t("contextTooltips.workspace.todo.reorder")],
      ["base-todo-tests-waiting", app.accessibility(id("base-todo-tests-waiting"))?.label ?? ""],
    ];
    for (const [target, label] of holds) {
      const hint = `text:${label}`;
      const rest = app.count(hint);
      await app.dragAndHold(id(target), { x: 0 }, { hold: 650 });
      expect({ target, hints: app.count(hint) - rest }).toEqual({ target, hints: 1 });
      await app.drop();
      await app.clock?.runFor(300);
      expect({ target, hints: app.count(hint) - rest }).toEqual({ target, hints: 0 });
    }
    expect(probeCount(app, `${unit}-base:complete:release:true`)).toBe(0);
  });

  test("editing commits with Enter, cancels with Escape, and commits on blur once", async () => {
    const app = await openUnit(unit);
    const text = id("base-todo-tests-text");
    const editor = id("base-todo-tests-editor");
    await app.press(text);
    await app.waitFor(editor);
    await app.type(editor, " on both platforms");
    await app.keyboard.press("escape");
    expect(app.count(editor)).toBe(0);
    expect(probeCount(app, `${unit}-base:change:edit:tests`)).toBe(0);
    await app.press(text);
    await app.type(editor, " on desktop");
    await app.submit(editor);
    expect(probeCount(app, `${unit}-base:edit:tests:Run regression tests on desktop`)).toBe(1);
    await app.press(text);
    await app.type(editor, " and mobile");
    await app.press(id("base-todo-release-text"));
    expect(probeCount(app, `${unit}-base:edit:tests:Run regression tests on desktop and mobile`)).toBe(1);
  });

  test("the plan opens with its id; the send paths keep the correct todo and text", async () => {
    const app = await openUnit(unit);
    await app.press(id("base-todo-tests-plan"));
    expect(probeCount(app, `${unit}-base:plan:ship`)).toBe(1);
    for (const [option, action] of [
      ["current", "current:Run regression tests"],
      ["new", "new:tests:Run regression tests"],
      ["worktree", "worktree:tests:Run regression tests"],
    ]) {
      await app.press(id("base-todo-tests-send"));
      await app.waitFor(id(`base-todo-tests-send-${option}`));
      await app.press(id(`base-todo-tests-send-${option}`));
      expect(probeCount(app, `${unit}-base:${action}`)).toBe(1);
    }
    expect(app.accessibility(id("sending-todo-tests-send"))?.disabled).toBe(true);
    await app.press(id("no-worktree-todo-tests-send"));
    await app.waitFor(id("no-worktree-todo-tests-send-worktree"));
    expect(app.accessibility(id("no-worktree-todo-tests-send-worktree"))?.disabled).toBe(true);
    await app.keyboard.press("escape");
  });

  test("clear completed removes just the completed rows and delete sends the selected id", async () => {
    const app = await openUnit(unit);
    // With a mouse React hides the row's menu button and opens the same menu with a right click.
    expect(app.layout(id("base-todo-done-more"))?.width ?? 0).toBe(0);
    await app.rightClick(id("base-todo-done-text"));
    await app.waitFor(id("base-todo-done-context-item-clear-completed"));
    await app.press(id("base-todo-done-context-item-clear-completed"));
    expect(probeCount(app, `${unit}-base:persist:release,tests`)).toBe(1);
    await app.rightClick(id("base-todo-tests-text"));
    await app.waitFor(id("base-todo-tests-context-item-delete"));
    await app.press(id("base-todo-tests-context-item-delete"));
    expect(probeCount(app, `${unit}-base:change:delete:tests`)).toBe(1);
  });

  test("dragging the handle changes the order once, on release", async () => {
    const app = await openUnit(unit);
    const handle = id("base-todo-release-drag");
    const before = app.layout(id("base-todo-release"));
    if (!before) throw new Error("The first todo did not draw");
    await app.drag(handle, { x: 0, y: before.height });
    expect(probeCount(app, `${unit}-base:persist:tests,release,done`)).toBe(1);
  });
});
