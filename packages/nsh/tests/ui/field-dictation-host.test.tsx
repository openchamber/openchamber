import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { fieldDictationHostStates, heldTranscript } from "../../src/ui/field-dictation-host.states";
import interactions from "../../units/field-dictation-host/interactions.json";
import reactDark from "../../units/field-dictation-host/react.dark.layout.json";
import reactLight from "../../units/field-dictation-host/react.light.layout.json";
import { isEmptyInBoth } from "../helpers/empty-box";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactHeightAroundLines } from "../helpers/wrapped-text";

const TITLE_LINE = 20;
const ERROR_LINE = 18;

describe("FieldDictationHost", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("field-dictation-host", { colorScheme: scheme });
      // The parts around a wrapped text, whose heights are checked line by line.
      const wrapped = new Set<string>();
      for (const { id, props } of fieldDictationHostStates) {
        const state = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!state) throw new Error(`Missing React layout for ${id}`);
        if (!isEmptyInBoth(app, id, state)) expect(app.layout(`id:${id}`)).not.toBeNull();
        if (props.error && props.showFailureToast !== false) {
          expect(react.nodes.some((node: { testID: string | null }) => node.testID === `${id}-1-retry`)).toBe(true);
          expect(app.layout(`id:${id}-1-retry`)).not.toBeNull();
          const title = expectReactHeightAroundLines(app, react.nodes, `${id}-1-title`, { lines: [TITLE_LINE] });
          const description = expectReactHeightAroundLines(app, react.nodes, `${id}-1-description`, { lines: [ERROR_LINE] });
          for (const around of [id, `${id}-1`]) expectReactHeightAroundLines(app, react.nodes, around, { inside: [title, description] });
          for (const part of [id, `${id}-1`, `${id}-1-title`, `${id}-1-description`]) wrapped.add(part);
        }
      }
      for (const node of react.nodes) {
        const id = node.testID;
        if (!id?.startsWith("field-dictation-host-")) continue;
        if (isEmptyInBoth(app, id, node)) continue;
        if (!wrapped.has(id)) expectReactBox({ id, height: app.layout(`id:${id}`)?.height }, { id, height: node.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("field-dictation-host");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("only a retained failure with recovery in the host exposes controls", async () => {
    const app = await openUnit("field-dictation-host");
    for (const { id, props } of fieldDictationHostStates) {
      const recover = `id:${id}-1-recover`;
      const retry = `id:${id}-1-retry`;
      if (!props.error || props.showFailureToast === false) {
        expect(app.count(recover)).toBe(0);
        expect(app.count(retry)).toBe(0);
        continue;
      }
      expect(app.accessibility(recover)).toMatchObject({
        role: "button",
        name: props.partialTranscript?.trim() ? "Insert transcript" : "Discard recording",
        disabled: false,
      });
      expect(app.accessibility(retry)).toMatchObject({ role: "button", name: "Retry transcription", disabled: false });
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("field-dictation-host");
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        if (step.waitFor) await app.waitUntil(() => app.shows(`id:${step.waitFor}`));
      }
      const action = from.endsWith("-rtl") ? "retry" : from.endsWith("-narrow") ? "accept" : "discard";
      expect(app.count(`id:${from}-1`)).toBe(0);
      for (const handler of ["retry", "accept", "discard"]) {
        expect(probeCount(app, `${from}-${handler}`)).toBe(Number(handler === action));
      }
      const state = fieldDictationHostStates.find((state) => state.id === from);
      for (const [source, text] of [["retry", "The completed note"], ["accept", state?.props.partialTranscript?.trim()]] as const) {
        expect(probeCount(app, `${from}-inserted:${text}`)).toBe(Number(source === action));
      }
      expect(probeCount(app, `${from}-mounted`)).toBe(1);
      expect(probeCount(app, `${from}-released`)).toBe(1);
      expect(probeCount(app, `${from}-busy`)).toBe(1);
      expect(probeCount(app, `${from}-idle`)).toBe(1);
      const other = from.endsWith("-rtl") ? "field-dictation-host-narrow" : "field-dictation-host-rtl";
      expect(app.shows(`id:${other}-1`)).toBe(true);
    });
  }

  test("the window stays busy while the last transcript is being delivered", async () => {
    const app = await openUnit("field-dictation-host", { clock: {} }, { state: "delivery-hold" });
    const id = "field-dictation-host-narrow";
    await app.press(`id:${id}-1-recover`);
    expect(app.count(`id:${id}-1`)).toBe(0);
    expect(probeCount(app, `${id}-idle`)).toBe(0);
    await app.clock?.runFor(250);
    expect(app.shows(`id:${id}-resolved`)).toBe(true);
    expect(probeCount(app, `${id}-idle`)).toBe(1);
  });

  test("changing the active field's insert callback delivers through the same engine to the new callback", async () => {
    const app = await openUnit("field-dictation-host");
    const id = "field-dictation-host-recording";
    expect(probeCount(app, `${id}-mounted`)).toBe(1);
    expect(probeCount(app, `${id}-busy`)).toBe(1);
    expect(app.count(`id:${id}-1-recover`)).toBe(0);
    await app.host.send("field-host:update-target");
    await app.host.send("field-host:deliver");
    expect(probeCount(app, `${id}-mounted`)).toBe(1);
    expect(probeCount(app, `${id}-released`)).toBe(0);
    expect(probeCount(app, `${id}-updated:${heldTranscript}`)).toBe(1);
    expect(probeCount(app, `${id}-inserted:${heldTranscript}`)).toBe(0);
  });
});
