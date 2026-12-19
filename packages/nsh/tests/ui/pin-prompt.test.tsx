import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { pinPromptPage, pinPromptStates, sharingOffMessage } from "../../src/ui/pin-prompt.states";
import interactions from "../../units/pin-prompt/interactions.json";
import reactDark from "../../units/pin-prompt/react.dark.layout.json";
import reactLight from "../../units/pin-prompt/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type LayoutNode = { testID: string | null; bounds: { height: number }; background: string | null; text?: string };
const hint = "PIN eingeben, um sie zu öffnen";
const wrong = (count: number) => `Falsche PIN. Verbleibende Versuche: ${count}`;
const failed = "Die Seite konnte nicht geöffnet werden.";
const digits = [1, 2, 3, 4, 5, 6];
const digit = (id: string, n: number) => `id:${id}-field-digit-${n}`;

async function play(app: App, steps: (typeof interactions)[number]["steps"]) {
  for (const step of steps) {
    if (step.type !== undefined && step.text !== undefined) await app.type(`id:${step.type}`, step.text);
    if (step.key) await app.keyboard.press(step.key.toLowerCase());
    if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("PinPrompt", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("pin-prompt", { colorScheme: scheme });
      for (const { id } of pinPromptStates) {
        await app.waitFor(`id:${id}`);
        for (const tag of [id, `${id}-field`, `${id}-status`]) {
          const expected = react.nodes.find((node: LayoutNode) => node.testID === tag);
          if (!expected) throw new Error(`Missing React reference for ${tag}`);
          expectReactBox({ id: expected?.testID, tag, height: app.layout(`id:${tag}`)?.height, fill: app.viewStyle(`id:${tag}`)?.backgroundColor ?? null }, {
            id: expected?.testID, tag, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("pin-prompt");
    await app.waitFor("id:pin-prompt-base-status");
    const texts = app.texts();
    expect(texts).toContain(hint);
    const referenceTexts = reactLight.nodes.flatMap((node: LayoutNode) => node.text ? [node.text] : []);
    expect(referenceTexts).toContain(hint);
    for (const text of referenceTexts) expect(texts).toContain(text);
  });

  test("names the group and each of its six text fields", async () => {
    const app = await openUnit("pin-prompt");
    const id = "pin-prompt-base";
    await app.waitFor(`id:${id}-field`);
    expect(app.accessibility(`id:${id}-field`)?.role).toBe("group");
    expect(app.accessibility(`id:${id}-field`)?.name).toBe("PIN-Code");
    expect(app.accessibility(`id:${id}-status`)?.name).toBe(hint);
    for (const n of digits) {
      const field = app.accessibility(digit(id, n));
      expect({ role: field?.role, name: field?.name, enabled: app.enabled(digit(id, n)), value: app.value(digit(id, n)) }).toEqual({
        role: "textbox", name: `PIN-Ziffer ${n}`, enabled: true, value: "",
      });
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const state = pinPromptStates.find(({ id }) => id === interaction.from);
      if (!state) throw new Error(`Missing fixture for ${interaction.id}`);
      const { id, outcome } = state;
      const app = await openUnit("pin-prompt");
      const status = `id:${id}-status`;
      await app.waitFor(status);
      await play(app, interaction.steps);

      const calls = `${id}:open:true`;
      const page = `${id}:page:${JSON.stringify(pinPromptPage(state))}`;
      const failure = `${id}:failure:true:${sharingOffMessage}`;
      const values = () => digits.map((n) => app.value(digit(id, n))).join("");
      if (interaction.id === "pin-prompt-incomplete-enter" || interaction.id === "pin-prompt-backspace") {
        expect(values()).toBe("1");
        expect(app.value(digit(id, 1))).toBe("1");
        expect(app.storage()[PROBE_KEY]).toBeUndefined();
        return;
      }

      const message = outcome === "wrong" ? wrong(2) : outcome === "unknown-attempts" ? wrong(0) : outcome === "failed" ? failed : hint;
      const forwardsPage = outcome === "opened" || outcome === "locked" || outcome === "wrong" || outcome === "unknown-attempts";
      await app.waitUntil(() => app.accessibility(status)?.name === message &&
        (forwardsPage ? probeCount(app, page) > 0 :
          outcome === "sharing-off" ? probeCount(app, failure) > 0 : probeCount(app, calls) > 0));
      expect(probeCount(app, calls)).toBe(1);
      expect(probeCount(app, page)).toBe(forwardsPage ? 1 : 0);
      expect(probeCount(app, failure)).toBe(outcome === "sharing-off" ? 1 : 0);

      const pending = outcome === "pending";
      const spinner = `id:${id}-spinner`;
      expect(app.count(spinner)).toBe(pending ? 1 : 0);
      for (const n of digits) expect(app.enabled(digit(id, n))).toBe(!pending);
      const reset = outcome === "wrong" || outcome === "unknown-attempts";
      expect(values()).toBe(reset ? "" : "123456");
      if (pending) {
        expect(app.accessibility(spinner)?.name ?? "").toBe("");
        expect(app.storage()[PROBE_KEY]).toBe(calls);
      }
      if (reset) {
        await app.keyboard.press("1");
        expect(app.value(digit(id, 1))).toBe("1");
        await app.keyboard.press("2");
        expect(app.value(digit(id, 2))).toBe("2");
        await play(app, interaction.steps.slice(2));
        await app.waitUntil(() => probeCount(app, page) === 2);
        expect(probeCount(app, calls)).toBe(2);
        expect(values()).toBe("");
      }
      if (outcome === "failed") {
        await app.submit(digit(id, 6));
        await app.waitUntil(() => probeCount(app, calls) === 2);
        expect(app.accessibility(status)?.name).toBe(failed);
      }
    });
  }
});
