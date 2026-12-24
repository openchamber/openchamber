import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { terminalTabsBarDeviceVariants, terminalTabsBarStates } from "../../src/ui/terminal-tabs-bar.states";
import reactDark from "../../units/terminal-tabs-bar/react.dark.layout.json";
import reactLight from "../../units/terminal-tabs-bar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...terminalTabsBarStates];
const BAR = "terminal-tabs-bar-default";
const variant = (device: "phone" | "tablet") => {
  const found = terminalTabsBarDeviceVariants.find((entry) => entry.device === device);
  if (!found) throw new Error(`no ${device} variant`);
  return openUnit(found.id, { width: found.width, height: found.height });
};

describe("TerminalTabsBar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("terminal-tabs-bar", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("terminal-tabs-bar");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the new tab button is named, shows its tooltip and creates once", async () => {
    const app = await openUnit("terminal-tabs-bar");
    expect(app.accessibility(`id:${BAR}-new`)?.label).toBe(t("contextTooltips.terminalBrowser.terminal.newTab"));
    await app.hover(`id:${BAR}-new`);
    await app.waitFor(`id:${BAR}-new-tooltip`);
    expect(app.texts()).toContain(t("contextTooltips.terminalBrowser.terminal.newTab"));
    await app.press(`id:${BAR}-new`);
    expect(probeCount(app, `${BAR}:create`)).toBe(1);
  });

  test("selecting and closing a tab report it once", async () => {
    const app = await openUnit("terminal-tabs-bar");
    await app.press(`id:${BAR}-strip-t1`);
    expect(probeCount(app, `${BAR}:select:t1`)).toBe(1);
    await app.hover(`id:${BAR}-strip-t3`);
    await app.press(`id:${BAR}-strip-t3-close`);
    expect(probeCount(app, `${BAR}:close:t3`)).toBe(1);
  });

  test("the bar is 28 points high on a desktop and 32 on a tablet", async () => {
    const desktop = await openUnit("terminal-tabs-bar");
    expect(desktop.layout(`id:${BAR}-new`)?.height).toBe(28);
    const tablet = await variant("tablet");
    expect(tablet.layout(`id:${BAR}-new`)?.height).toBe(32);
    expect(tablet.layout(`id:${BAR}`)?.height).toBe(32);
  });

  test("a phone in portrait shows the tabs sheet instead of the strip", async () => {
    const app = await variant("phone");
    expect(app.count(`id:${BAR}-strip`)).toBe(0);
    expect(app.count(`id:${BAR}-new`)).toBe(0);
    expect(app.shows(`id:${BAR}`)).toBe(true);
    expect(app.accessibility(`id:${BAR}-sheet`)).toMatchObject({ role: "button", name: "dev server 3" });
    expect(app.texts()).toContain("3");
    await app.press(`id:${BAR}-sheet`);
    await app.press(`id:${BAR}-sheet-select-t1`);
    expect(probeCount(app, `${BAR}:select:t1`)).toBe(1);
  });
});
