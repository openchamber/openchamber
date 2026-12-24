import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { mobileAppSettingsStates, mobileAppSettingsUnit } from "../../src/ui/mobile-app-settings.states";
import interactions from "../../units/mobile-app-settings/interactions.json";
import reactDark from "../../units/mobile-app-settings/react.dark.layout.json";
import reactLight from "../../units/mobile-app-settings/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState, type ReferenceDump } from "../helpers/react-reference";

const OPTIONS = { off: "Off", working: "While working", always: "Always" } as const;
type Mode = keyof typeof OPTIONS;

const selector = (part: string, frame: string = mobileAppSettingsUnit) => `id:${frame}-${part}`;
const pressCount = (app: App, value: Mode) => probeCount(app, `keep-screen-awake:${value}`);

function expectSelection(app: App, value: Mode, frame: string = mobileAppSettingsUnit) {
  for (const option of Object.keys(OPTIONS)) {
    expect(app.accessibility(selector(option, frame))?.pressed).toBe(String(option === value));
  }
}

type Box = { y: number; width: number };

const CHIP_GAP = 2;
const CHIP_LINE = 28 + CHIP_GAP;

function heightAddedByWrapping(frame: string, boundsOf: (target: string) => Box | null | undefined) {
  const bounds = (part: string) => {
    const found = boundsOf(`${frame}-${part}`);
    if (!found) throw new Error(`${frame}-${part} has no box`);
    return found;
  };
  const chips = Object.keys(OPTIONS).map(bounds);
  const room = bounds("choices").width - 2 * CHIP_GAP;
  let line = 0;
  let used = 0;
  const expected = chips.map(({ width }, index) => {
    if (index > 0 && used + CHIP_GAP + width > room) {
      line += 1;
      used = width;
    } else {
      used += index > 0 ? CHIP_GAP + width : width;
    }
    return line;
  });
  const top = chips[0]?.y ?? NaN;
  expect({ frame, lines: chips.map(({ y }) => Math.round((y - top) / CHIP_LINE)) }).toEqual({ frame, lines: expected });
  return line * CHIP_LINE;
}

async function play(app: App, name: string) {
  const interaction = interactions.find(({ id }) => id === `${mobileAppSettingsUnit}-${name}`);
  if (!interaction) throw new Error(`Unknown mobile app settings interaction: ${name}`);

  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    else if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
    else if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
    else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("MobileAppSettings", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React boxes and fills in both widths (${scheme})`, async () => {
      const app = await openUnit(mobileAppSettingsUnit, { colorScheme: scheme });
      const reference: ReferenceDump = react;
      for (const { id } of mobileAppSettingsStates[0].frames) {
        for (const part of ["frame", "row", "choices", "info", "off", "working", "always"]) {
          expect(reference.nodes.some((node) => node.testID === `${id}-${part}`)).toBe(true);
        }
        expect(reference.nodes.some((node) => node.testID === id)).toBe(true);
      }
      const wrapping: string[] = [];
      for (const { id } of mobileAppSettingsStates[0].frames) {
        const extra = heightAddedByWrapping(id, (target) => app.layout(`id:${target}`));
        const reactExtra = heightAddedByWrapping(id, (target) => reference.nodes.find(({ testID }) => testID === target)?.bounds);
        if (extra === reactExtra) continue;
        for (const target of [id, `${id}-frame`, `${id}-row`, `${id}-choices`]) {
          const node = reference.nodes.find(({ testID }) => testID === target);
          const style = app.viewStyle(`id:${target}`);
          expectReactBox(
            { id: target, height: (app.layout(`id:${target}`)?.height ?? NaN) - extra, fill: style?.backgroundColor ?? null },
            { id: target, height: (node?.bounds.height ?? NaN) - reactExtra, fill: node?.background ?? null },
          );
          expect({ target, opacity: style?.effectiveOpacity }).toEqual({ target, opacity: node?.effectiveOpacity });
          wrapping.push(target);
        }
      }
      expectReferenceBoxes(app, reference, wrapping);

      await play(app, "hover-chip");
      const working = `${mobileAppSettingsUnit}-working`;
      expectReactBox({ id: working, hover: app.viewStyle(`id:${working}`)?.backgroundColor ?? null }, {
        id: working, hover: referenceState(reference, working, "hover"),
      });
      expectSelection(app, "off");
      expect(pressCount(app, "working")).toBe(0);
    });
  }

  test("renders all the React texts", async () => {
    const app = await openUnit(mobileAppSettingsUnit);
    const reference: { nodes: { text?: string | null }[] } = reactLight;
    const expected = reference.nodes.flatMap((node) => node.text ? [node.text] : []);
    expect(expected).toContain("Mobile app");
    for (const text of expected) expect(app.texts()).toContain(text);
  });

  test("names the group and every control, with only Off pressed on a fresh install", async () => {
    const app = await openUnit(mobileAppSettingsUnit);
    expect(app.accessibility(selector("choices"))).toMatchObject({ role: "group", name: "Keep screen awake" });
    expect(app.accessibility(selector("info"))).toMatchObject({
      role: "button", name: "More information", disabled: false, expanded: false,
    });
    for (const [value, name] of Object.entries(OPTIONS)) {
      expect(app.accessibility(selector(value))).toMatchObject({ role: "button", name, disabled: false });
    }
    expectSelection(app, "off");
  });

  for (const [value, interaction] of [["working", "enter"], ["always", "space"]] as const) {
    test(`activates ${value} by ${interaction} once and updates the store`, async () => {
      const app = await openUnit(mobileAppSettingsUnit);
      await play(app, interaction);
      expect(pressCount(app, value)).toBe(1);
      expectSelection(app, value);
      expectSelection(app, value, "mobile-app-settings-narrow");
      expect(app.accessibility(selector("info"))?.expanded).toBe(false);
    });
  }

  for (const value of ["off", "working", "always"] as const) {
    test(`pressing ${value} invokes the setter once with that value`, async () => {
      const app = await openUnit(mobileAppSettingsUnit);
      await play(app, `press-${value}`);
      expectSelection(app, value);
      for (const option of ["off", "working", "always"] as const) {
        expect(pressCount(app, option)).toBe(Number(option === value));
      }
    });
  }

  test("arrow keys leave chip selection alone", async () => {
    const app = await openUnit(mobileAppSettingsUnit);
    await play(app, "arrow");
    expectSelection(app, "off");
    expect(pressCount(app, "working")).toBe(0);
    expect(pressCount(app, "always")).toBe(0);
    await app.keyboard.press("space");
    expect(pressCount(app, "working")).toBe(1);
    expectSelection(app, "working");
  });

  for (const value of ["working", "always"] as const) {
    test(`shows the saved ${value} choice on mount`, async () => {
      const frame = `mobile-app-settings-selected-${value}`;
      const app = await openUnit(frame);
      expectSelection(app, value, frame);
    });
  }

  test("an unsupported device has no section or actionable choice, even with a stored preference", async () => {
    const frame = "mobile-app-settings-unavailable";
    const app = await openUnit(frame);
    // The host lists no view without a height. The 360 px frame still shows in the width of the fixture around it.
    expect(app.layout("id:fixture")).toMatchObject({ width: 392, height: 32 });
    expect(app.count(`id:${frame}`)).toBe(0);
    await expect(app.press(selector("always", frame))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(pressCount(app, "always")).toBe(0);
  });

  for (const interaction of ["hint-press", "hint-hover", "hint-focus"]) {
    test(`${interaction} shows the explanation without changing the setting`, async () => {
      const app = await openUnit(mobileAppSettingsUnit);
      await play(app, interaction);
      expect(app.accessibility(selector("info"))?.expanded).toBe(true);
      expect(app.texts()).toContain('"While working" keeps the screen on while the open session or one of its subagents runs. Applies on this device only.');
      expectSelection(app, "off");
      expect(pressCount(app, "working")).toBe(0);
    });
  }

  for (const [interaction, value] of [
    ["hint-toggle", "off"], ["hint-leave", "off"], ["hint-escape", "off"], ["hint-outside", "always"],
  ] as const) {
    test(`${interaction} dismisses the hint and preserves the chip action`, async () => {
      const app = await openUnit(mobileAppSettingsUnit);
      await play(app, interaction);
      await app.waitUntil(() => !app.shows(selector("hint")));
      expect(app.accessibility(selector("info"))?.expanded).toBe(false);
      expectSelection(app, value);
      expect(pressCount(app, "always")).toBe(Number(value === "always"));
    });
  }

  test("the info hint opens and closes on touch", async () => {
    const app = await open("../../harness/Harness.tsx", {
      platform: "ios",
      host: { params: { unit: mobileAppSettingsUnit } },
    });
    await play(app, "hint-toggle");
    expect(app.accessibility(selector("info"))?.expanded).toBe(false);
    expectSelection(app, "off");
    await play(app, "press-working");
    expect(pressCount(app, "working")).toBe(1);
    expectSelection(app, "working");
  });

  test("Arabic mirrors the choices and shows the translated explanation", async () => {
    const frame = "mobile-app-settings-rtl";
    const app = await openUnit("mobile-app-settings-rtl-closed");
    await app.waitFor(selector("info", frame));
    await play(app, "rtl");
    expect(app.accessibility(selector("info", frame))?.expanded).toBe(true);
    expect(app.texts()).toContain("تطبيق الجوال");
    expect(app.texts()).toContain("مع «أثناء العمل» تبقى الشاشة مضاءة ما دامت الجلسة المفتوحة أو أحد وكلائها الفرعيين قيد التشغيل. ينطبق على هذا الجهاز فقط.");
    expectSelection(app, "working", frame);
    const off = app.layout(selector("off", frame));
    const always = app.layout(selector("always", frame));
    expect(off?.x ?? Number.NaN).toBeGreaterThan(always?.x ?? Number.NaN);
  });
});
