import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { mobileRowDisplayItemsStates, rowDisplayItems } from "../../src/ui/mobile-row-display-items.states";
import interactions from "../../units/mobile-row-display-items/interactions.json";
import reactDark from "../../units/mobile-row-display-items/react.dark.layout.json";
import reactLight from "../../units/mobile-row-display-items/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-row-display-items";
const base = `${unit}-base`;
const labels = ["Pinned can be in work", "Detailed rows", "Name worktrees by branch", "Show subagent sessions"];

type ReferenceRow = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  states: { hover: { background: string | null } };
  text: string | null;
};

const fill = (app: App, id: string) => app.viewStyle(`id:${id}`)?.backgroundColor ?? null;

type InteractionStep = { press?: string; hover?: string; key?: string; waitFor?: string };

async function play(app: App, steps: readonly InteractionStep[]) {
  for (const step of steps) {
    if (step.press) await app.press(`id:${step.press}`);
    if (step.hover) await app.hover(`id:${step.hover}`);
    if (step.key) await app.keyboard.press(step.key.replace(/^Arrow/, "").toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("MobileRowDisplayItems", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    const reference = (row: string): ReferenceRow => {
      const expected = react.nodes.find((node: ReferenceRow) => node.testID === `${base}-${row}`);
      if (!expected) throw new Error(`Missing React baseline for ${row} (${scheme})`);
      return expected;
    };
    for (const { id, open, props, sessionWorkEnabled } of mobileRowDisplayItemsStates) {
      test(`shows the correct rows and check marks in ${id} (${scheme})`, async () => {
        const app = await openUnit(id, { colorScheme: scheme });
        await app.waitFor(`id:${id}-trigger`);
        if (open) await app.waitFor(`id:${id}-detailed`);

        for (const [row, prop] of rowDisplayItems) {
          const item = `${id}-${row}`;
          const visible = open && (sessionWorkEnabled || row !== "pinned-in-work");
          expect(app.count(`id:${item}`)).toBe(Number(visible));
          expect(app.count(`id:${item}-check`)).toBe(Number(visible && props[prop]));
          if (!visible) continue;

          const height = app.layout(`id:${item}`)?.height;
          if (id === base) {
            const expected = reference(row);
            expectReactBox({ id: expected?.testID, height: height }, { id: expected?.testID, height: expected.bounds.height });
            expectReactBox({ id: item, fill: fill(app, item) }, { id: item, fill: expected.background });
          } else {
            expect(height).toBeGreaterThanOrEqual(40);
          }
        }
      });
    }

    test(`hover takes the React highlight (${scheme})`, async () => {
      const app = await openUnit(base, { colorScheme: scheme });
      const hovered = interactions.find(({ id }) => id === `${unit}-hovered`);
      if (!hovered) throw new Error("Missing hover interaction");
      await play(app, hovered.steps);
      expectReactBox({ id: `${base}-branch-names`, hover: fill(app, `${base}-branch-names`) }, {
        id: `${base}-branch-names`, hover: reference("branch-names").states.hover.background,
      });
    });
  }

  test("shows React's texts and names each menu item and trigger", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${base}-detailed`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(app.accessibility(`id:${base}-trigger`)).toMatchObject({ role: "button", name: "Display mode" });
    rowDisplayItems.forEach(([row], index) => {
      expect(app.accessibility(`id:${base}-${row}`)).toMatchObject({ role: "menuitem", name: labels[index] });
    });
  });

  test("reads the translated labels in the narrow and RTL menus", async () => {
    const narrow = await openUnit(`${unit}-narrow`);
    await narrow.waitFor(`id:${unit}-narrow-branch-names`);
    expect(narrow.accessibility(`id:${unit}-narrow-branch-names`)?.name).toBe("Nommer les worktrees d’après leur branche");

    const rtl = await openUnit(`${unit}-rtl`);
    await rtl.waitFor(`id:${unit}-rtl-detailed-check`);
    expect(rtl.accessibility(`id:${unit}-rtl-detailed`)?.name).toBe("صفوف مفصّلة");
    const check = rtl.layout(`id:${unit}-rtl-detailed-check`);
    const row = rtl.layout(`id:${unit}-rtl-detailed`);
    if (!check || !row) throw new Error("Missing RTL menu item or check mark");
    expect(check.x).toBeLessThan(row.x + row.width / 2);
  });

  const choices = new Map<string, readonly [string, boolean | null]>([
    [`${unit}-pinned-toggled`, ["pinned-in-work:true", true]],
    [`${unit}-detailed-toggled`, ["detailed:false", false]],
    [`${unit}-branch-toggled`, ["branch-names:true", true]],
    [`${unit}-keyboard-selected`, ["subagents:false", null]],
  ]);

  const writes = new Map<string, string>([
    [`${unit}-detailed-toggled`, '{"sidebarDetailedZoneRows":false}'],
    [`${unit}-branch-toggled`, '{"sidebarWorktreeNameByBranch":true}'],
    [`${unit}-keyboard-selected`, '{"sidebarShowSubagentSessions":false}'],
  ]);

  for (const { id, from, steps } of interactions) {
    if (id === `${unit}-hovered` || id.startsWith(`${unit}-state-`)) continue;
    test(id, async () => {
      const app = await openUnit(from);
      await play(app, steps);
      const choice = choices.get(id);
      if (choice) {
        const [call, checked] = choice;
        await app.waitUntil(() => probeCount(app, call) > 0);
        expect(probeCount(app, call)).toBe(1);
        const patch = writes.get(id);
        if (patch) expect(probeCount(app, `save:${patch}`)).toBe(1);
        if (checked !== null) {
          const row = call.split(":")[0];
          expect(app.count(`id:${from}-${row}-check`)).toBe(Number(checked));
          return;
        }
      }

      if (id === `${unit}-opened`) {
        expect(app.accessibility(`id:${from}-trigger`)?.expanded).toBe(true);
      } else {
        await app.waitUntil(() => app.count(`id:${from}-detailed`) === 0);
        expect(app.accessibility(`id:${from}-trigger`)?.expanded ?? false).toBe(false);
        if (id === `${unit}-escaped`) {
          await app.keyboard.press("enter");
          await app.waitFor(`id:${from}-detailed`);
        }
      }
    });
  }

  test("a disabled menu row does not change settings or dismiss the menu", async () => {
    const id = `${unit}-disabled`;
    const app = await openUnit(id);
    for (const [row] of rowDisplayItems) {
      const item = `id:${id}-${row}`;
      expect(app.accessibility(item)?.disabled).toBe(true);
      await expect(app.press(item)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${row}:true`)).toBe(0);
      expect(probeCount(app, `${row}:false`)).toBe(0);
    }
    expect(app.accessibility(`id:${id}-trigger`)?.expanded).toBe(true);
  });
});
