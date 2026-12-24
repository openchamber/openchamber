import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { AccessibilityNode } from "nsh/test";

import { mobileConnectionWelcomeStates } from "../../src/ui/mobile-connection-welcome.states";
import interactions from "../../units/mobile-connection-welcome/interactions.json";
import reactDark from "../../units/mobile-connection-welcome/react.dark.layout.json";
import reactLight from "../../units/mobile-connection-welcome/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

const unit = "mobile-connection-welcome";
const manual = "الاتصال عبر العنوان";
const address = "label:عنوان URL للخادم";
const connect = "role:button[اتصال]";
const normalize = (text: string) => text.replace(/\s+/g, " ").trim();

function findManualButton(node: AccessibilityNode | null): AccessibilityNode | undefined {
  if (!node) return undefined;
  if (node.role === "button" && node.name.includes(manual)) return node;
  for (const child of node.children) {
    const button = findManualButton(child);
    if (button) return button;
  }
  return undefined;
}

describe("MobileConnectionWelcome", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state has React's height, fill and text, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitFor("id:fixture");
      const nodes: ReferenceNode[] = react.nodes;
      for (const { id, props } of mobileConnectionWelcomeStates) {
        const expected = nodes.find((node) => node.testID === id);
        if (!expected?.text) throw new Error(`No React reference text for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
        expect(app.shows(`id:${id} >> text:وكلاؤك، أينما كنت.`)).toBe(true);
        expect(normalize(app.texts().join(""))).toContain(normalize(expected.text));
        if (props.notice) {
          const { label } = props.notice;
          const message = app.texts().find((text) => text.includes(label));
          if (!message) throw new Error(`No notice names ${label}`);
          expect(app.shows(`id:${id} >> text:${message}`)).toBe(true);
          expect(expected.text).toContain(message);
        }
        expect(probeCount(app, `${id}:onConnected`)).toBe(0);
      }
    });
  }

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(unit, {}, { state: from });
      await app.waitFor(`id:${from}`);
      for (const step of steps) {
        if (step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        if (step.press) await app.press(`id:${step.press}`);
      }
      if (steps.some(({ key, press }) => key === "Escape" || press === "panel-close")) {
        await app.waitFor(address, { state: "gone" });
        expect(app.shows("id:panel-title")).toBe(false);
      } else {
        await app.waitFor(address);
        expect(app.value(address)).toBe("");
        expect(app.accessibility(connect)).toMatchObject({ name: "اتصال", role: "button", disabled: true });
      }
      expect(probeCount(app, `${from}:onConnected`)).toBe(0);
    });
  }

  test("tapping the manual tile opens the form; its empty address cannot connect", async () => {
    const state = "mobile-connection-welcome-base";
    const app = await openUnit(unit, {}, { state });
    await app.waitFor(`id:${state}`);
    expect(findManualButton(app.accessibility(`id:${state}`))?.disabled).toBe(false);
    await app.press(`id:${state} >> text:${manual}`);
    await app.waitFor(address);
    expect(app.accessibility(address)?.name).toBe("عنوان URL للخادم");
    expect(app.value(address)).toBe("");
    expect(app.enabled(connect)).toBe(false);
    await expect(app.press(connect)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${state}:onConnected`)).toBe(0);
  });
});
