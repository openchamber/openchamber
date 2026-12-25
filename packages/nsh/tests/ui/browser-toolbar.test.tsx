import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { browserToolbarStates } from "../../src/ui/browser-toolbar.states";
import reactDark from "../../units/browser-toolbar/react.dark.layout.json";
import reactLight from "../../units/browser-toolbar/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { expectEnterKeepsCaret } from "../helpers/enter-keeps-caret";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "browser-toolbar";
const states = [...browserToolbarStates];

describe("BrowserToolbar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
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
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("navigation buttons are named, call once, and take no press when they cannot go", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:browser-toolbar-base-back")?.name).toBe("Back");
    await app.press("id:browser-toolbar-base-back");
    expect(probeCount(app, "browser-toolbar-base:back")).toBe(1);
    expect(app.accessibility("id:browser-toolbar-base-forward")?.disabled).toBe(true);
    await expect(app.press("id:browser-toolbar-base-forward")).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "browser-toolbar-base:forward")).toBe(0);
    await app.press("id:browser-toolbar-base-reload");
    expect(probeCount(app, "browser-toolbar-base:reload")).toBe(1);
  });

  test("while loading, reload becomes stop", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:browser-toolbar-loading-reload")?.name).toBe("Stop");
    expect(app.accessibility("id:browser-toolbar-base-reload")?.name).toBe("Reload");
  });

  test("home and the row actions show only when given, pressed while on", async () => {
    const app = await openUnit(UNIT);
    expect(app.count("id:browser-toolbar-base-home")).toBe(0);
    await app.press("id:browser-toolbar-full-home");
    expect(probeCount(app, "browser-toolbar-full:home")).toBe(1);
    expect(app.accessibility("id:browser-toolbar-full-device")?.pressed).toBe("true");
    expect(app.accessibility("id:browser-toolbar-full-annotate")?.pressed).toBe("true");
    await app.press("id:browser-toolbar-full-annotate");
    expect(probeCount(app, "browser-toolbar-full:annotate")).toBe(1);
  });

  test("the address shows its host apart from the rest until focused", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("localhost:5173/dashboard?tab=activity");
    expect(app.accessibility("id:browser-toolbar-base-address")?.label).toBe("Browser address");
    await app.type("id:browser-toolbar-base-address", "x");
    await app.waitFor("id:browser-toolbar-base-shown", { state: "gone" });
  });

  test("typing changes the address and Return submits it", async () => {
    const app = await openUnit(UNIT);
    await app.type("id:browser-toolbar-no-external-address", "example.com");
    expect(probeCount(app, "browser-toolbar-no-external:address:example.com")).toBe(1);
    await app.submit("id:browser-toolbar-no-external-address");
    expect(probeCount(app, "browser-toolbar-no-external:submit:")).toBe(1);
  });

  test("a zoom other than 100 % shows its reset", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).toContain("125%");
    expect(app.count("id:browser-toolbar-base-zoom-reset")).toBe(0);
    await app.press("id:browser-toolbar-zoomed-zoom-reset");
    expect(probeCount(app, "browser-toolbar-zoomed:zoom-reset")).toBe(1);
  });

  test("an address mark names itself", async () => {
    const app = await openUnit(UNIT);
    expect(app.accessibility("id:browser-toolbar-mark-mark")?.label).toBe("Opened by the agent");
  });
});

test("Enter keeps the cursor in the address", async () => {
  await expectEnterKeepsCaret(await openUnit("browser-toolbar"), "id:browser-toolbar-no-external-address");
});
