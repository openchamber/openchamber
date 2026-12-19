import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { BANNER_UNIT, externalOpenCodePluginBannerStates as states, GLOBAL_CONFIG_PATH, PLUGIN_PATH } from "../../src/ui/external-open-code-plugin-banner.states";
import interactions from "../../units/external-open-code-plugin-banner/interactions.json";
import reactDark from "../../units/external-open-code-plugin-banner/react.dark.layout.json";
import reactLight from "../../units/external-open-code-plugin-banner/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type Step = { press: string } | { hover: string } | { key: string } | { waitFor: string };
type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
  states?: { hover?: { background: string | null } };
};

const banner = (part: string) => `${BANNER_UNIT}-${part}`;
const selector = (part: string) => `id:${banner(part)}`;
const addLabel = "إضافة إلى إعدادات OpenCode";
const removeLabel = "إزالة";
const copyLabel = "نسخ المسار";

function canvasFill(color: string | null | undefined) {
  if (!color) return null;
  const alpha = color.length === 9 ? Number.parseInt(color.slice(7), 16) : 255;
  return [...[1, 3, 5].map((offset) => Math.round((Number.parseInt(color.slice(offset, offset + 2), 16) * alpha) / 255)), alpha];
}

async function openBanner(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(BANNER_UNIT, { colorScheme });
  await app.waitFor(selector("base-add"));
  return app;
}

async function play(app: App, steps: Step[]) {
  for (const step of steps) {
    if ("press" in step) await app.press(`id:${step.press}`);
    else if ("hover" in step) await app.hover(`id:${step.hover}`);
    else if ("waitFor" in step) await app.waitFor(`id:${step.waitFor}`);
    else await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
  }
}

describe("ExternalOpenCodePluginBanner", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openBanner(scheme);
      for (const { id, props } of states) {
        const frame = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-frame`);
        expect(frame).toBeDefined();
        expect(app.count(`id:${id}-frame`)).toBe(1);
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const status = props.status;
        if (!status || status.delivery === "file" || status.delivery === "restart" || (!status.inGlobalConfig && status.loadedInDirectory === true)) {
          expect(expected).toBeUndefined();
          expect(app.count(`id:${id}`)).toBe(0);
          continue;
        }
        expect(expected).toBeDefined();
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: canvasFill(app.viewStyle(`id:${id}`)?.backgroundColor) }, {
          id, height: expected?.bounds.height, fill: canvasFill(expected?.background),
        });
      }
    });

    test(`copy takes the React hover fill, ${scheme}`, async () => {
      const app = await openBanner(scheme);
      const interaction = interactions.find(({ id }) => id === banner("copy-hover"));
      if (!interaction) throw new Error("Missing copy hover interaction");
      await play(app, interaction.steps);
      const expected = react.nodes.find((node: ReferenceNode) => node.testID === banner("base-copy"));
      expect(expected?.states?.hover?.background).toBeTruthy();
      expect(canvasFill(app.viewStyle(selector("base-copy"))?.backgroundColor)).toEqual(canvasFill(expected?.states?.hover?.background));
    });
  }

  test("shows React's texts", async () => {
    const app = await openBanner();
    const texts = app.texts();
    const nodes: ReferenceNode[] = reactLight.nodes;
    for (const node of nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("hides for managed OpenCode and a plugin already loaded only in the project", async () => {
    const app = await openBanner();
    for (const suffix of ["managed", "restart", "unavailable", "project-only"]) {
      expect(app.count(selector(suffix))).toBe(0);
    }
    expect(app.shows(selector("narrow-add"))).toBe(true);
    expect(app.count(selector("narrow-copy"))).toBe(0);
    expect(app.count(selector("remote-add"))).toBe(0);
  });

  test("warns when the project has not loaded a registered plugin", async () => {
    const app = await openBanner();
    expect(app.texts().some((text) => text.includes("لم يحمّلها لهذا المشروع") && text.includes(GLOBAL_CONFIG_PATH))).toBe(true);
    expect(app.viewStyle(selector("not-loaded"))?.backgroundColor).not.toBe(app.viewStyle(selector("registered"))?.backgroundColor);
    expect(app.viewStyle(selector("registered-unknown"))?.backgroundColor).toBe(app.viewStyle(selector("registered"))?.backgroundColor);
    expect(app.shows(selector("not-loaded-remove"))).toBe(true);
  });

  test("names every control and disables only configuration actions while busy", async () => {
    const app = await openBanner();
    for (const suffix of ["base", "narrow", "busy-add"]) {
      expect(app.accessibility(selector(`${suffix}-add`))).toMatchObject({ role: "button", name: addLabel, disabled: suffix === "busy-add" });
    }
    for (const suffix of ["registered", "not-loaded", "added", "busy-remove", "rtl"]) {
      expect(app.accessibility(selector(`${suffix}-remove`))).toMatchObject({ role: "button", name: removeLabel, disabled: suffix === "busy-remove" });
    }
    for (const suffix of ["base", "registered", "not-loaded", "added", "busy-add", "busy-remove", "rtl"]) {
      expect(app.accessibility(selector(`${suffix}-copy`))).toMatchObject({ role: "button", name: copyLabel, disabled: false });
    }
    for (const [suffix, action] of [["busy-add", "add"], ["busy-remove", "remove"]]) {
      await expect(app.press(selector(`${suffix}-${action}`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `${banner(suffix)}:${action}`)).toBe(0);
    }
    await app.press(selector("busy-add-copy"));
    expect(probeCount(app, `${banner("busy-add")}:copy:${PLUGIN_PATH}`)).toBe(1);
    expect(app.clipboard()).toBe(PLUGIN_PATH);
  });

  for (const interaction of interactions.filter(({ id }) => id !== banner("copy-hover") && id !== banner("keyboard-copy"))) {
    test(interaction.id, async () => {
      const app = await openBanner();
      const removes = interaction.id === banner("add-then-remove");
      if (removes) {
        await play(app, interaction.steps.slice(0, 2));
        expect(app.count(selector("base-add"))).toBe(0);
        expect(app.texts().filter((text) => text.includes("تمت إضافة إضافة OpenChamber إلى") && text.includes(GLOBAL_CONFIG_PATH))).toHaveLength(2);
        await play(app, interaction.steps.slice(2));
        expect(app.count(selector("base-remove"))).toBe(0);
      } else {
        await play(app, interaction.steps);
        expect(app.count(selector("base-add"))).toBe(0);
      }
      expect(probeCount(app, `${banner("base")}:add`)).toBe(1);
      expect(probeCount(app, `${banner("base")}:remove`)).toBe(removes ? 1 : 0);
    });
  }

  test("Tab reaches Copy path and Space copies once without changing configuration", async () => {
    const app = await openBanner();
    const interaction = interactions.find(({ id }) => id === banner("keyboard-copy"));
    if (!interaction) throw new Error("Missing keyboard copy interaction");
    await play(app, interaction.steps);
    expect(probeCount(app, `${banner("base")}:copy:${PLUGIN_PATH}`)).toBe(1);
    expect(app.clipboard()).toBe(PLUGIN_PATH);
    expect(probeCount(app, `${banner("base")}:add`)).toBe(0);
  });
});
