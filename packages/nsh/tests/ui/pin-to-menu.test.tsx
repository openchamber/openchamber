import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { pinToLists, pinToMenuStates } from "../../src/ui/pin-to-menu.states";
import interactions from "../../units/pin-to-menu/interactions.json";
import reactDark from "../../units/pin-to-menu/react.dark.layout.json";
import reactLight from "../../units/pin-to-menu/react.light.layout.json";
import { oneLayer } from "../helpers/focus-layer";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text?: string | null;
  states: { hover: { background: string | null } };
};
const referenceNodes = (scheme: "light" | "dark"): readonly ReferenceNode[] => (scheme === "light" ? reactLight : reactDark).nodes;
const selector = (id: string) => `id:${id}`;
const fill = (app: App, id: string) => app.viewStyle(selector(id))?.backgroundColor ?? null;
const hidden = (app: App, id: string) => app.waitUntil(() => app.count(selector(id)) === 0, { timeout: 2000 });
const openState = (state: string, extra: Record<string, string> = {}) => openUnit("pin-to-menu", { platform: "linux", clock: {} }, { state, ...extra });
const keys = new Map([
  ["Tab", "tab"], ["ArrowDown", "down"], ["ArrowUp", "up"], ["ArrowLeft", "left"], ["ArrowRight", "right"],
  ["Enter", "enter"], ["Escape", "escape"], ["Space", "space"], ["Control+n", "ctrl+n"], ["Control+p", "ctrl+p"],
]);

async function play(
  app: App,
  interaction: typeof interactions[number],
  after?: (step: typeof interactions[number]["steps"][number], index: number) => Promise<void>,
) {
  for (const [index, step] of interaction.steps.entries()) {
    if ("press" in step && step.press) await app.press(selector(step.press));
    if ("hover" in step && step.hover) await app.hover(selector(step.hover));
    if ("key" in step && step.key) {
      const key = keys.get(step.key);
      if (!key) throw new Error(`Unknown interaction key ${step.key}`);
      await app.keyboard.press(key);
    }
    if (step.waitFor) await app.waitFor(selector(step.waitFor));
    await after?.(step, index);
  }
}

function referenceNode(scheme: "light" | "dark", id: string): ReferenceNode {
  const node = referenceNodes(scheme).find((entry) => entry.testID === id);
  if (!node) throw new Error(`Missing ${scheme} React layout node ${id}`);
  return node;
}

describe("PinToMenu", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`every captured row has React's height, fill and text (${scheme})`, async () => {
      const app = await openUnit("pin-to-menu", { colorScheme: scheme });
      await app.hover("id:pin-to-menu-rtl");
      for (const state of pinToMenuStates.filter((entry) => !entry.group)) {
        const { id } = state;
        const parts = [`${id}-frame`, `${id}-parent`];
        if (state.parentOpen) parts.push(id);
        else expect(app.count(selector(id))).toBe(0);
        if (state.open) {
          parts.push(`${id}-default`, ...pinToLists.map((list) => `${id}-list-${list.id}`), `${id}-separator`, `${id}-new`);
          if (state.current) parts.push(`${id}-unpin`, `${id}-check`);
        } else {
          expect(app.count(selector(`${id}-default`))).toBe(0);
        }
        for (const part of parts) {
          await app.waitFor(selector(part));
          const expected = referenceNode(scheme, part);
          expectReactBox({ id: part, height: app.layout(selector(part))?.height, fill: fill(app, part) }, {
            id: part, height: expected.bounds.height, fill: part === "pin-to-menu-rtl" ? oneLayer(expected.background) : expected.background,
          });
        }
      }
      const texts = referenceNodes(scheme).flatMap((node) => node.text ? [node.text] : []);
      expect(texts).toContain("Pin to");
      for (const text of texts) expect(app.texts()).toContain(text);
    });
  }

  test("names the submenu and every control; selection is a check on an ordinary menu item", async () => {
    const id = "pin-to-menu-custom";
    const app = await openState(id);
    await app.waitFor(selector(`${id}-list-work`));
    expect(app.accessibility(selector(`${id}-parent`))).toMatchObject({ role: "button", name: "More actions", expanded: true });
    expect(app.accessibility(selector(id))).toMatchObject({ role: "menuitem", name: "Pin to", expanded: true });
    const rows = [
      ["default", "Pinned"],
      ...pinToLists.map((list) => [`list-${list.id}`, list.name]),
      ["new", "New list…"],
      ["unpin", "Unpin session"],
    ];
    for (const [part, name] of rows) {
      expect(app.accessibility(selector(`${id}-${part}`))).toMatchObject({ role: "menuitem", name, disabled: false });
    }
    const check = app.layout(selector(`${id}-check`));
    const row = app.layout(selector(`${id}-list-work`));
    expect(check && row && check.y >= row.y && check.y < row.y + row.height).toBe(true);
    expect(app.count(selector(`${id}-check`))).toBe(1);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const { id, from } = interaction;
      const app = await openState(from);
      const defaultRow = `${from}-default`;
      const workRow = `${from}-list-work`;
      const highlight = referenceNode("light", "pin-to-menu-unpinned-default").states.hover.background;
      const expectHighlighted = (row: string) => app.waitUntil(() => fill(app, row) === highlight, { timeout: 2000 });
      await play(app, interaction, async (step, index) => {
        if (id === "pin-to-menu-keyboard-select" && index >= 4 && index <= 9) {
          await expectHighlighted(index % 2 === 0 ? defaultRow : workRow);
        }
        if (id === "pin-to-menu-keyboard-return" && step.waitFor === defaultRow) await expectHighlighted(defaultRow);
        if (id === "pin-to-menu-keyboard-dismiss" && "key" in step && step.key === "Escape" && index === 5) {
          await hidden(app, defaultRow);
          await expectHighlighted(from);
        }
      });
      if (id === "pin-to-menu-hover-disabled") {
        expect(app.accessibility(selector(from))?.disabled).toBe(true);
        await expect(app.press(selector(from))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
        expect(app.count(selector(defaultRow))).toBe(0);
      }
      if (id === "pin-to-menu-pointer-open" || id === "pin-to-menu-keyboard-open") {
        expect(app.accessibility(selector(from))?.expanded).toBe(true);
        if (id === "pin-to-menu-pointer-open") {
          await app.hover(selector(workRow));
          await expectHighlighted(workRow);
        } else {
          await expectHighlighted(defaultRow);
        }
      }
      if (id === "pin-to-menu-keyboard-return") {
        expect(app.accessibility(selector(from))?.expanded).toBe(false);
        await expectHighlighted(from);
        await app.keyboard.press("right");
        await app.waitFor(selector(defaultRow));
        await expectHighlighted(defaultRow);
        await app.keyboard.press("left");
        await hidden(app, defaultRow);
        await expectHighlighted(from);
      }
      const list = id === "pin-to-menu-choose-default" ? "null"
        : id === "pin-to-menu-move-to-custom" || id === "pin-to-menu-keyboard-select" ? "work" : null;
      expect(probeCount(app, `${from}:pin`)).toBe(list ? 1 : 0);
      if (list) expect(probeCount(app, `${from}:pin:${list}`)).toBe(1);
      expect(probeCount(app, `${from}:request`)).toBe(id === "pin-to-menu-request-list" ? 1 : 0);
      expect(probeCount(app, `${from}:unpin`)).toBe(id === "pin-to-menu-remove-pin" ? 1 : 0);
      const pressesItem = interaction.steps.length === 1 && "press" in interaction.steps[0];
      if (pressesItem || id === "pin-to-menu-keyboard-select" || id === "pin-to-menu-keyboard-dismiss") {
        await hidden(app, from);
        expect(app.accessibility(selector(`${from}-parent`))?.expanded ?? false).toBe(false);
      }
      if (id === "pin-to-menu-keyboard-dismiss") {
        await app.keyboard.press("enter");
        await app.waitFor(selector(from));
        await expectHighlighted(from);
      }
    });
  }

  test("pins to the new list only when creation returns its ID", async () => {
    const interaction = interactions.find((entry) => entry.id === "pin-to-menu-request-list");
    if (!interaction) throw new Error("Missing new-list interaction");
    const { from } = interaction;
    const app = await openState(from, { creation: "complete" });
    await play(app, interaction);
    expect(probeCount(app, `${from}:request`)).toBe(1);
    expect(probeCount(app, `${from}:pin`)).toBe(1);
    expect(probeCount(app, `${from}:pin:created`)).toBe(1);
  });

  test("with no custom lists, shows Pinned and New list without Unpin", async () => {
    const id = "pin-to-menu-empty";
    const app = await openUnit(id);
    await app.waitFor(selector(`${id}-new`));
    expect(app.texts()).toContain("Pinned");
    expect(app.count(selector(`${id}-list-work`))).toBe(0);
    expect(app.count(selector(`${id}-unpin`))).toBe(0);
    expect(app.accessibility(selector(`${id}-new`))?.name).toBe("New list…");
  });

  for (const id of ["pin-to-menu-list-limit", "pin-to-menu-section-limit"]) {
    test(`hides creation at the ${id.replace("pin-to-menu-", "")}`, async () => {
      const app = await openUnit(id);
      await app.waitFor(selector(`${id}-default`));
      expect(app.count(selector(`${id}-new`))).toBe(0);
      expect(app.count(selector(`${id}-separator`))).toBe(0);
      expect(app.count(selector(`${id}-check`))).toBe(0);
      expect(app.accessibility(selector(`${id}-unpin`))?.name).toBe("Unpin session");
    });
  }

  test("translates the action names in the Arabic fixture", async () => {
    const id = "pin-to-menu-arabic";
    const app = await openUnit(id);
    await app.waitFor(selector(`${id}-new`));
    expect(app.accessibility(selector(id))?.name).toBe("تثبيت في");
    expect(app.accessibility(selector(`${id}-default`))?.name).toBe("المثبّتة");
    expect(app.accessibility(selector(`${id}-unpin`))?.name).toBe("إلغاء تثبيت الجلسة");
  });
});
