import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { archiveAllDropdownStates } from "../../src/ui/archive-all-dropdown.states";
import interactions from "../../units/archive-all-dropdown/interactions.json";
import reactDark from "../../units/archive-all-dropdown/react.dark.layout.json";
import reactLight from "../../units/archive-all-dropdown/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";
import type { ReferenceDump } from "../helpers/react-reference";

const unit = "archive-all-dropdown";
const base = `${unit}-base`;
const narrow = `${unit}-narrow`;
const rtl = `${unit}-rtl`;
const triggerName = "Alle Sitzungen archivieren";
const confirmName = "Alle archivieren";
const cancelName = "Abbrechen";
const selector = (id: string) => `id:${id}`;
const fill = (app: App, id: string) => app.viewStyle(selector(id))?.backgroundColor ?? null;

type ArchiveReference = { nodes: Array<ReferenceDump["nodes"][number] & { text?: string | null }> };

const keyNames = new Map([
  ["ArrowDown", "down"],
  ["ArrowUp", "up"],
  ["Shift+Tab", "shift+tab"],
  ["Control+n", "ctrl+n"],
  ["Control+p", "ctrl+p"],
]);

function expectHighlight(app: App, item: "confirm" | "cancel") {
  const other = item === "cancel" ? "confirm" : "cancel";
  const expected = referenceState(reactLight, `${narrow}-${item}`, "hover");
  expect(expected).not.toBeNull();
  expectReactBox({ id: `${base}-${item}`, hover: fill(app, `${base}-${item}`) }, { id: `${base}-${item}`, hover: expected });
  expect(fill(app, `${base}-${other}`)).toBeNull();
}

function openFixture(options: Parameters<typeof openUnit>[1] = {}) {
  return openUnit(unit, { platform: "linux", clock: {}, ...options });
}

async function ready(app: App) {
  await app.waitFor(selector(`${narrow}-confirm`));
  expect(app.shows(selector(`${rtl}-tooltip`))).toBe(false);
}

function expectTrigger(app: App, id: string, expanded: boolean) {
  const target = selector(id);
  const node = app.accessibility(target);
  expect(node?.role).toBe("button");
  expect(node?.name).toBe(triggerName);
  expect(node?.expanded ?? false).toBe(expanded);
  expect(app.enabled(target)).toBe(true);
}

function expectItems(app: App, id: string) {
  for (const [suffix, name] of [["confirm", confirmName], ["cancel", cancelName]]) {
    const target = selector(`${id}-${suffix}`);
    expect(app.accessibility(target)?.role).toBe("menuitem");
    expect(app.accessibility(target)?.name).toBe(name);
    expect(app.enabled(target)).toBe(true);
  }
}

async function expectClosed(app: App, id: string) {
  await app.waitUntil(() => !app.shows(selector(`${id}-confirm`)));
  expectTrigger(app, id, false);
}

describe("ArchiveAllDropdown", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the closed triggers, open narrow menu rows and translated RTL tooltip match React (${scheme})`, async () => {
      const app = await openFixture({ colorScheme: scheme });
      await ready(app);
      const reference: ArchiveReference = react;
      const ids = [
        ...archiveAllDropdownStates.flatMap(({ id }) => [id, `${id}-frame`, `${id}-icon`]),
        `${narrow}-confirm`, `${narrow}-cancel`, `${rtl}-tooltip`,
      ];
      for (const id of ids) expect(reference.nodes.some((node) => node.testID === id)).toBe(true);
      expectReferenceBoxes(app, reference, [`${rtl}-tooltip`]);
      expectTrigger(app, base, false);
      expectTrigger(app, rtl, false);
      expectTrigger(app, narrow, true);
      expectItems(app, narrow);
      expect(app.shows(selector(`${base}-confirm`))).toBe(false);
      expect(app.shows(selector(`${base}-tooltip`))).toBe(false);
      const menuTexts = app.texts();
      await app.press(selector(`${narrow}-cancel`));
      await app.hover(selector(rtl));
      await app.clock?.runFor(550);
      await app.waitFor(selector(`${rtl}-tooltip`));
      expectReferenceBoxes(app, { nodes: reference.nodes.filter((node) => node.testID === `${rtl}-tooltip`) });
      const texts = [...menuTexts, ...app.texts()];
      for (const node of reference.nodes) {
        if (node.text) expect(texts).toContain(node.text);
      }
      for (const text of [confirmName, cancelName, triggerName]) expect(texts).toContain(text);
    });
  }

  for (const scenario of interactions) {
    test(scenario.id, async () => {
      const app = await openFixture();
      await ready(app);
      for (const step of scenario.steps) {
        if ("press" in step && step.press) await app.press(selector(step.press));
        if ("hover" in step && step.hover) await app.hover(selector(step.hover));
        if ("key" in step && step.key) {
          await app.keyboard.press(keyNames.get(step.key) ?? step.key.toLowerCase());
          if (step.key === "Control+n") expectHighlight(app, "cancel");
          if (step.key === "Control+p") expectHighlight(app, "confirm");
        }
        if ("waitFor" in step && step.waitFor) await app.waitFor(selector(step.waitFor));
      }

      const id = scenario.from;
      const name = scenario.id.slice(unit.length + 1);
      const open = ["pointer-open", "hover-then-press", "keyboard-highlight", "escape-returns-focus", "rtl-open"].includes(name);
      if (open) {
        expectTrigger(app, id, true);
        expectItems(app, id);
        await app.waitUntil(() => !app.shows(selector(`${id}-tooltip`)));
      } else {
        await expectClosed(app, id);
      }

      const called = name === "pointer-confirm" || name === "keyboard-confirm" ? 1 : 0;
      expect(probeCount(app, `${base}:onArchiveAll`)).toBe(called);
      expect(probeCount(app, `${rtl}:onArchiveAll`)).toBe(0);
      expect(probeCount(app, `${narrow}:onArchiveAll`)).toBe(0);

      if (name === "hover" || name === "keyboard-focus") {
        const bubble = app.layout(selector(`${id}-tooltip`));
        const anchor = app.layout(selector(id));
        expect(bubble?.y).toBe((anchor?.y ?? 0) + 36);
        expect(app.texts()).toContain(triggerName);
      }
      if (name === "keyboard-highlight" || name === "escape-returns-focus") {
        expectHighlight(app, name === "keyboard-highlight" ? "cancel" : "confirm");
      }
    });
  }

  test("the pointer waits 500 ms for the hint and leaving hides it without opening the menu", async () => {
    const app = await openFixture();
    await ready(app);
    await app.press(selector(`${narrow}-cancel`));
    await app.hover(selector(base));
    await app.clock?.runFor(450);
    expect(app.shows(selector(`${base}-tooltip`))).toBe(false);
    await app.clock?.runFor(100);
    expect(app.shows(selector(`${base}-tooltip`))).toBe(true);
    await app.hover(selector(`${unit}-outside`));
    await app.waitUntil(() => !app.shows(selector(`${base}-tooltip`)));
    await expectClosed(app, base);
    expect(probeCount(app, `${base}:onArchiveAll`)).toBe(0);
  });

  test("a touch hold shows the hint without opening the menu, and a later tap opens it", async () => {
    const app = await openFixture({ platform: "ios" });
    await ready(app);
    await app.press(selector(`${narrow}-cancel`));
    await app.longPress(selector(base));
    await app.waitFor(selector(`${base}-tooltip`));
    await expectClosed(app, base);
    await app.clock?.runFor(1500);
    expect(app.shows(selector(`${base}-tooltip`))).toBe(true);
    await app.clock?.runFor(350);
    expect(app.shows(selector(`${base}-tooltip`))).toBe(false);
    await app.press(selector(base));
    await app.waitFor(selector(`${base}-confirm`));
    expect(probeCount(app, `${base}:onArchiveAll`)).toBe(0);
  });
});
