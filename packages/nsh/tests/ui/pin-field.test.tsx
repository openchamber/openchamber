import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { pinFieldStates } from "../../src/ui/pin-field.states";
import interactions from "../../units/pin-field/interactions.json";
import reactDark from "../../units/pin-field/react.dark.layout.json";
import reactLight from "../../units/pin-field/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { referenceState } from "../helpers/react-reference";

type TestApp = Awaited<ReturnType<typeof openUnit>>;
const indexes = [1, 2, 3, 4, 5, 6];
const digit = (id: string, index: number) => `id:${id}-digit-${index}`;
const values = (app: TestApp, id: string) => indexes.map((index) => app.value(digit(id, index)));
const base = "pin-field-base";
const empty = ["", "", "", "", "", ""];

describe("PinField", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every frame, group and digit has React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("pin-field", { colorScheme: scheme });
      for (const { id } of pinFieldStates) {
        const ids = [`${id}-frame`, id, ...indexes.map((index) => `${id}-digit-${index}`)];
        for (const testID of ids) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect(expected).toBeDefined();
          expect(app.count(`id:${testID}`)).toBe(1);
          if (!expected) continue;
          expectReactBox({
            id: testID,
            height: app.layout(`id:${testID}`)?.height,
            fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { id: testID, height: expected.bounds.height, fill: expected.background });
        }
      }
      const texts = app.texts();
      for (const node of react.nodes) if (node.text) expect(texts).toContain(node.text);
    });
  }

  test("names every textbox in Arabic and keeps the PIN left to right", async () => {
    const app = await openUnit("pin-field");
    const rtl = "pin-field-rtl";
    await app.waitUntil(() => app.accessibility(`id:${rtl}`)?.label === "رمز PIN");
    for (const { id, props } of pinFieldStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({ role: "group", name: "رمز PIN" });
      expect(values(app, id)).toEqual(empty);
      for (const index of indexes) {
        expect(app.accessibility(digit(id, index))).toMatchObject({
          role: "textbox",
          name: `الرقم ${index} من رمز PIN`,
          disabled: props.disabled === true,
        });
      }
    }
    expect(app.layout(digit(rtl, 1))?.x).toBe(app.layout(`id:${rtl}-frame`)?.x);
    expect(app.layout(digit(rtl, 6))?.x).toBe((app.layout(digit(rtl, 1))?.x ?? 0) + 5 * 28);
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("pin-field");
      for (const step of steps) {
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("focus" in step && step.focus) await app.press(`id:${step.focus}`);
        if ("press" in step && step.press) {
          const pressed = app.press(`id:${step.press}`);
          if (id === "pin-field-disabled-press") {
            await expect(pressed).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          } else {
            await pressed;
          }
        }
        if ("type" in step && step.type) await app.type(`id:${step.type}`, step.text);
        if ("key" in step && step.key) {
          if (id === "pin-field-complete" && step.key === "Enter") {
            expect(probeCount(app, `${from}:onComplete`)).toBe(1);
            expect(probeCount(app, `${from}:pin:012345`)).toBe(1);
          }
          await app.keyboard.press(step.key);
        }
      }

      switch (id) {
        case "pin-field-hover":
          expectReactBox({ id: `${from}-digit-1`, hover: app.viewStyle(digit(from, 1))?.backgroundColor ?? null }, {
            id: `${from}-digit-1`, hover: referenceState(reactLight, `${from}-digit-1`, "hover"),
          });
          expect(values(app, from)).toEqual(empty);
          break;
        case "pin-field-keyboard-focus":
          expect(values(app, from)).toEqual(["", "7", "", "", "", ""]);
          break;
        case "pin-field-disabled-press":
          expect(values(app, from)).toEqual(empty);
          expect(probeCount(app, `${from}:onComplete`)).toBe(0);
          break;
        case "pin-field-partial-edit":
          expect(values(app, from)).toEqual(["4", "", "", "", "", ""]);
          expect(probeCount(app, `${from}:onComplete`)).toBe(0);
          break;
        case "pin-field-backspace":
          expect(values(app, from)).toEqual(["1", "9", "", "", "", ""]);
          expect(probeCount(app, `${from}:onComplete`)).toBe(0);
          break;
        case "pin-field-complete":
          expect(values(app, from)).toEqual("012345".split(""));
          expect(probeCount(app, `${from}:onComplete`)).toBe(2);
          expect(probeCount(app, `${from}:pin:012345`)).toBe(2);
          break;
        case "pin-field-filled-disabled":
          expect(values(app, from)).toEqual("012345".split(""));
          for (const index of indexes) expect(app.enabled(digit(from, index))).toBe(false);
          await expect(app.press(digit(from, 1))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, `${from}:onComplete`)).toBe(1);
          expect(probeCount(app, `${from}:pin:012345`)).toBe(1);
          break;
        case "pin-field-rejected":
          expect(values(app, from)).toEqual(empty);
          expect(probeCount(app, `${from}:onComplete`)).toBe(1);
          expect(probeCount(app, `${from}:pin:012345`)).toBe(1);
          await app.keyboard.press("9");
          expect(values(app, from)).toEqual(["9", "", "", "", "", ""]);
          break;
        default:
          throw new Error(`Missing assertions for ${id}`);
      }
    });
  }

  test("a reset key of zero focuses the first digit when the field mounts", async () => {
    const app = await openUnit("pin-field");
    await app.keyboard.press("2");
    expect(values(app, "pin-field-reset")).toEqual(["2", "", "", "", "", ""]);
  });

  test("pastes digits at the destination, ignores separators, and clips to six", async () => {
    const app = await openUnit("pin-field");
    await app.paste(digit(base, 1), { text: "0 - 1" });
    expect(values(app, base)).toEqual(["0", "1", "", "", "", ""]);
    expect(probeCount(app, `${base}:onComplete`)).toBe(0);

    await app.paste(digit(base, 3), { text: "2 · 3 / 4 - 5 - 67890" });
    expect(values(app, base)).toEqual("012345".split(""));
    expect(probeCount(app, `${base}:onComplete`)).toBe(1);
    expect(probeCount(app, `${base}:pin:012345`)).toBe(1);
  });

  test("ignores non-digit input and clears a filled cell without moving backward", async () => {
    const app = await openUnit("pin-field");
    await app.type(digit(base, 1), "x");
    expect(values(app, base)).toEqual(empty);
    await app.paste(digit(base, 1), { text: "123" });
    await app.keyboard.press("shift+tab");
    await app.keyboard.press("backspace");
    expect(values(app, base)).toEqual(["1", "2", "", "", "", ""]);
    await app.keyboard.press("9");
    expect(values(app, base)).toEqual(["1", "2", "9", "", "", ""]);
    expect(probeCount(app, `${base}:onComplete`)).toBe(0);
  });
});
