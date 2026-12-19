import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { EXTENSION_BLOCK_LONG_ANSWER, EXTENSION_BLOCK_RESIZED_HEIGHT, extensionBlockFrameStates } from "../../src/ui/extension-block-frame.states";
import interactions from "../../units/extension-block-frame/interactions.json";
import reactDark from "../../units/extension-block-frame/react.dark.layout.json";
import reactLight from "../../units/extension-block-frame/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "extension-block-frame";
const retryButton = "extension-block-frame-retry-button";
const retryContent = "extension-block-frame-retry-content";
const contractFrame = "id:contract-frame";

describe("ExtensionBlockFrame", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`reserves React's height and paints its fill in every state, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, height: 1700 });
      await app.waitFor(`id:${retryButton}`);
      for (const { id } of extensionBlockFrameStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React did not capture ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts and a localized retry control", async () => {
    const app = await openUnit(unit);
    await app.waitFor(`id:${retryButton}`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    const retry = reactLight.nodes.find((node: { testID: string | null }) => node.testID === retryButton);
    expect(retry?.text).toBeTruthy();
    expect(app.accessibility(`id:${retryButton}`)).toMatchObject({ role: "button", name: retry?.text });
    expect(app.count("id:extension-block-frame-rtl-unavailable")).toBe(1);
    expect(app.count("id:extension-block-frame-narrow-button")).toBe(0);
  });

  for (const { id, steps } of interactions) {
    test(`${id}: retry reaches the guest and reports one press`, async () => {
      const app = await openUnit(unit);
      for (const step of steps) {
        if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        else if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if ("focus" in step && step.focus === retryButton) await app.keyboard.press("tab");
        else if ("key" in step && step.key === "Enter") await app.keyboard.press("return");
      }
      expect(app.count(`id:${retryButton}`)).toBe(0);
      expect(app.count(`id:${retryContent}`)).toBe(1);
      await app.waitUntil(() => app.layout("id:extension-block-frame-retry")?.height === EXTENSION_BLOCK_RESIZED_HEIGHT);
      await app.waitUntil(() => probeCount(app, "retry") === 1);
    });
  }

  test("mounts the guest only after completion and first visibility, and keeps it on leaving", async () => {
    const app = await openUnit(unit, {}, { exercisePane: "true" });
    expect(app.layout(contractFrame)?.height).toBe(144);
    expect(app.count("id:contract-guest")).toBe(0);
    await app.press("id:contract-finish");
    expect(app.count("id:contract-guest")).toBe(0);
    await app.press("id:contract-reveal");
    expect(app.count("id:contract-guest")).toBe(1);
    expect(app.texts()).toContain("plugin:extension-block-frame-ready/block/block.html/contract");
    await app.press("id:contract-leave");
    expect(app.count("id:contract-guest")).toBe(1);
  });

  test("forwards the guest's answer once and passes the updated answer back", async () => {
    const app = await openUnit(unit, {}, { exercisePane: "true" });
    await app.press("id:contract-reveal");
    expect(app.count("id:contract-guest")).toBe(0);
    await app.press("id:contract-finish");
    const button = "id:contract-answer";
    expect(app.accessibility(button)).toMatchObject({ role: "button", name: "Answer" });
    await app.press(button);
    expect(app.texts()).toContain(EXTENSION_BLOCK_LONG_ANSWER);
    expect(app.accessibility(button)?.disabled).toBe(true);
    await expect(app.press(button)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.waitUntil(() => probeCount(app, "answer:FixtureChart") === 1);
  });

  test("rounds and clamps reported heights and restores the last height before a remounted guest loads", async () => {
    const app = await openUnit(unit, {}, { exercisePane: "true" });
    await app.press("id:contract-reveal");
    await app.press("id:contract-finish");
    await app.press("id:contract-resize");
    expect(app.layout(contractFrame)?.height).toBe(98);
    await app.press("id:contract-leave");
    await app.press("id:contract-remount");
    await app.press("id:contract-remount");
    expect(app.layout(contractFrame)?.height).toBe(98);
    expect(app.count("id:contract-guest")).toBe(0);
    await app.press("id:contract-reveal");
    await app.press("id:contract-shrink");
    expect(app.layout(contractFrame)?.height).toBe(24);
  });
});
