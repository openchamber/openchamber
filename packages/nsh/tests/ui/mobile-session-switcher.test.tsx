import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/mobile-session-switcher/react.dark.layout.json";
import reactLight from "../../units/mobile-session-switcher/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const partIds = ["switcher-panel", ...[0, 1, 2].flatMap((row) => [`switcher-row-${row}`, `switcher-row-${row}-title`, `switcher-row-${row}-meta`, `switcher-row-${row}-time`])];

describe("MobileSessionSwitcher", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-session-switcher", { colorScheme: scheme });
      for (const id of partIds) {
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
    const app = await openUnit("mobile-session-switcher");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("is a dialog of recent sessions; an untitled one says so and the current one is selected", async () => {
    const app = await openUnit("mobile-session-switcher");
    expect(app.accessibility("id:switcher-panel")).toMatchObject({ role: "dialog", label: t("sessions.switcher.openAria") });
    expect(app.texts()).toContain(t("sessions.sidebar.session.untitled"));
    expect(app.viewStyle("id:switcher-row-0")?.backgroundColor).not.toBeUndefined();
    expect(probeCount(app, "shown")).toBe(1);
  });

  test("choosing a session closes the switcher once", async () => {
    const app = await openUnit("mobile-session-switcher");
    await app.press("id:switcher-row-1");
    expect(probeCount(app, "close")).toBe(1);
  });

  test("Escape closes it", async () => {
    const app = await openUnit("mobile-session-switcher");
    await app.keyboard.press("escape");
    expect(probeCount(app, "close")).toBe(1);
  });

  test("every row is a button named by its title, the untitled one by the untitled label", async () => {
    const app = await openUnit("mobile-session-switcher");
    const names = [0, 1, 2].map((row) => app.accessibility(`id:switcher-row-${row}`));
    expect(names.map((node) => node?.role)).toEqual(["button", "button", "button"]);
    expect(names.map((node) => node?.label ?? node?.name)).toEqual([
      "Fix the sidebar sync",
      "Перенести композер на нативну оболонку й перевірити кожен стан",
      t("sessions.sidebar.session.untitled"),
    ]);
  });

  test("Tab reaches the first row and Space chooses it, closing once", async () => {
    const app = await openUnit("mobile-session-switcher");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "close")).toBe(1);
  });

  test("each row shows its project as meta and its compact age", async () => {
    const app = await openUnit("mobile-session-switcher");
    expect(app.accessibility("id:switcher-row-0-meta")?.name).toBe("OpenChamber");
    expect(app.count("id:switcher-row-0-time")).toBe(1);
  });

  test("without sessions it says there are none", async () => {
    const app = await openUnit("mobile-session-switcher", {}, { variant: "empty" });
    expect(app.texts()).toContain(t("sessions.switcher.empty"));
  });

  test("on a tablet it is a popover at the anchor", async () => {
    const app = await openUnit("mobile-session-switcher", {}, { variant: "tablet" });
    expect(app.layout("id:switcher-panel")?.width).toBe(380);
  });
});
