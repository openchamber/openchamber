import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { sessionAiRenameFixture as fixture, sessionAiRenameMenuItemStates as states } from "../../src/ui/session-ai-rename-menu-item.states";
import german from "../../src/lib/i18n/catalogs/de.json";
import interactions from "../../units/session-ai-rename-menu-item/interactions.json";
import reactDark from "../../units/session-ai-rename-menu-item/react.dark.layout.json";
import reactLight from "../../units/session-ai-rename-menu-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type LayoutNode = {
  testID: string | null;
  text?: string | null;
  bounds: { height: number };
  background: string | null;
  states?: { hover?: { background: string | null } };
};

const unit = "session-ai-rename-menu-item";
const target = (id: string) => `id:${id}`;
const keys = new Map([
  ["End", "end"], ["ArrowDown", "down"], ["ArrowUp", "up"], ["Enter", "enter"], [" ", "space"], ["Escape", "escape"],
]);
const fill = (app: App, id: string) => app.viewStyle(target(id))?.backgroundColor ?? null;

async function openMenu(options: Parameters<typeof openUnit>[1] = {}) {
  const app = await openUnit(unit, options);
  await app.waitFor(target(`${unit}-ready`));
  return app;
}

describe("SessionAiRenameMenuItem", () => {
  for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`each item has React's height, fill and text (${colorScheme})`, async () => {
      const app = await openMenu({ colorScheme });
      const nodes: readonly LayoutNode[] = reference.nodes;
      for (const { id } of states) {
        const expected = nodes.find((node) => node.testID === id);
        expect(expected?.bounds.height ?? 0).toBeGreaterThan(0);
        expect(app.count(target(id))).toBe(1);
        expectReactBox({ id: expected?.testID, height: app.layout(target(id))?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id, fill: fill(app, id) }, { id, fill: expected?.background });
      }
      const texts = nodes.flatMap((node) => node.text ? [node.text] : []);
      expect(texts).toContain(german[fixture.actionLabel]);
      for (const text of texts) expect(app.texts()).toContain(text);
    });
  }

  test("the menu exposes the localized action and its disabled state; disabled items do nothing", async () => {
    const app = await openMenu();
    expect(app.accessibility(target(fixture.trigger))).toMatchObject({ role: "button", name: german[fixture.triggerLabel] });
    for (const { id, disabled } of states) {
      expect(app.accessibility(target(id))).toMatchObject({ role: "menuitem", name: german[fixture.actionLabel], disabled });
      if (!disabled) continue;
      await expect(app.press(target(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `rename:${id}`)).toBe(0);
      expect(app.shows(target(id))).toBe(true);
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openMenu({ clock: {} });
      const source = states.find(({ id }) => id === interaction.from);
      if (!source) throw new Error(`Unknown interaction start: ${interaction.from}`);

      let selected: string | undefined;
      let closed = false;
      for (const step of interaction.steps) {
        if ("press" in step) {
          await app.press(target(step.press));
          selected = step.press;
        } else if ("hover" in step) {
          await app.hover(target(step.hover));
          const hint = `text:${german[source.hint]}`;
          await app.clock?.runFor(350);
          expect(app.shows(hint)).toBe(false);
          await app.waitFor(hint, { timeout: 1000 });
          expect(app.shows(hint)).toBe(true);
          const node: LayoutNode | undefined = reactLight.nodes.find((entry: LayoutNode) => entry.testID === source.id);
          expectReactBox({ id: source.id, hover: fill(app, source.id) }, {
            id: source.id, hover: source.disabled ? null : node?.states?.hover?.background,
          });
          await app.hover(target(fixture.trigger));
          await app.waitUntil(() => !app.shows(hint), { timeout: 1000 });
        } else {
          const key = keys.get(step.key);
          if (!key) throw new Error(`Unknown interaction key: ${step.key}`);
          await app.keyboard.press(key);
          if (step.key === "Enter") selected = `${unit}-error`;
          if (step.key === " ") selected = `${unit}-ready`;
          if (step.key === "Escape") closed = true;
          if (step.key === "End" || step.key === "ArrowDown" || step.key === "ArrowUp") {
            const highlighted = step.key === "ArrowUp" ? `${unit}-ready` : `${unit}-error`;
            const node: LayoutNode | undefined = reactLight.nodes.find((entry: LayoutNode) => entry.testID === highlighted);
            expect(node?.states?.hover?.background).toBeTruthy();
            expectReactBox({ id: highlighted, hover: fill(app, highlighted) }, { id: highlighted, hover: node?.states?.hover?.background });
            await app.clock?.runFor(550);
            expect(app.shows(`text:${german[source.hint]}`)).toBe(false);
          }
        }
      }
      if (selected || closed) {
        await app.waitUntil(() => !app.shows(target(source.id)), { timeout: 1000 });
        expect(app.accessibility(target(fixture.trigger))?.expanded ?? false).toBe(false);
      }
      for (const { id } of states) expect(probeCount(app, `rename:${id}`)).toBe(id === selected ? 1 : 0);
    });
  }
});
