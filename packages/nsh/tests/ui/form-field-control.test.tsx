import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { formFieldControlStates } from "../../src/ui/form-field-control.states";
import reactDark from "../../units/form-field-control/react.dark.layout.json";
import reactLight from "../../units/form-field-control/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";
import { heightAroundTexts } from "../helpers/wrapped-text";

const calls = (app: App, prefix: string) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix));
const parts = ["", "-link", "-boolean", "-number", "-text", "-other", "-option-0", "-option-1", "-option-2"];

const LINE = 18;
const narrow = "form-field-control-long";

type Bounds = { y: number; height: number };

/** The narrow state's height and its option's without the lines of the title and the option label, which both wrap. */
function heightsAroundNarrowTexts(boundsOf: (id: string) => Bounds | null | undefined) {
  const whole = boundsOf(narrow);
  const option = boundsOf(`${narrow}-option-0`);
  if (!whole || !option) throw new Error("The narrow state has no box");
  const title = { height: option.y - whole.y - 4, line: LINE };
  const label = { height: option.height - 8, line: LINE };
  return { whole: heightAroundTexts(whole.height, [title, label]), option: heightAroundTexts(option.height, [label]) };
}

describe("FormFieldControl", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state and control is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("form-field-control", { colorScheme: scheme });
      let compared = 0;
      for (const { id: state, field } of formFieldControlStates) {
        for (const suffix of parts) {
          const id = `${state}${suffix}`;
          // React names the box around the "rtl" state like the "rtl-frame" state inside the next one, so the last is the state.
          // React's checkbox carries a hidden 1 px input for form submission, which the reference names after the field.
          const hiddenInput = (suffix === "-number" || suffix === "-text") && (field.type === "boolean" || field.type === "multiselect");
          // The clash also leaves the answer field of "rtl-frame" unnamed in the reference; the state's own height covers it.
          if (id === "form-field-control-rtl-frame-text") {
            expect(app.layout(`id:${id}`)?.height).toBe(app.layout("id:form-field-control-text-text")?.height);
            continue;
          }
          const expected = hiddenInput ? undefined : react.nodes.findLast((node: { testID: string | null }) => node.testID === id);
          if (!expected) {
            expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
            continue;
          }
          compared += 1;
          const wraps = state === narrow;
          expectReactBox({ id, height: wraps ? undefined : app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
            id, height: wraps ? undefined : expected.bounds.height, fill: expected.background,
          });
        }
      }
      expect(heightsAroundNarrowTexts((id) => app.layout(`id:${id}`))).toEqual(
        heightsAroundNarrowTexts((id) => react.nodes.find((node: { testID: string | null }) => node.testID === id)?.bounds),
      );
      expect(compared).toBeGreaterThanOrEqual(formFieldControlStates.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("form-field-control");
    expectReactTexts(app, reactLight.nodes);
  });

  test("a required field says so, and a missing one turns its label to the error color", async () => {
    const app = await openUnit("form-field-control");
    expect(app.texts()).toContain("Required");
    expect(app.spanStyle("id:form-field-control-missing >> text:Runtime").color).not.toBe(app.spanStyle("id:form-field-control-options >> text:Runtime").color);
  });

  test("a recommended option drops its marker and shows the badge", async () => {
    const app = await openUnit("form-field-control");
    expect(app.texts()).toContain("Bun");
    expect(app.texts()).not.toContain("Bun (recommended)");
    expect(app.texts()).toContain("recommended");
  });

  test("a single choice picks one option and clears a custom answer", async () => {
    const app = await openUnit("form-field-control");
    await app.press("id:form-field-control-options-option-1");
    expect(calls(app, "form-field-control-options:updateValue:")).toEqual(['form-field-control-options:updateValue:runtime:{"selected":["node"],"custom":false}']);
    expect(app.accessibility("id:form-field-control-options-option-1")?.pressed).toBe("true");
    expect(app.accessibility("id:form-field-control-options-option-0")?.pressed).toBe("false");
  });

  test("a picked option is cleared by pressing it again", async () => {
    const app = await openUnit("form-field-control");
    const option = "id:form-field-control-options-option-1";
    await app.press(option);
    await app.press(option);
    expect(app.accessibility(option)?.pressed).toBe("false");
    expect(calls(app, "form-field-control-options:updateValue:").at(-1)).toBe('form-field-control-options:updateValue:runtime:{"selected":[]}');
  });

  test("a multiselect option toggles in and out of the selection", async () => {
    const app = await openUnit("form-field-control");
    await app.press("id:form-field-control-multiselect-option-1");
    await app.press("id:form-field-control-multiselect-option-0");
    expect(calls(app, "form-field-control-multiselect:updateValue:")).toEqual([
      'form-field-control-multiselect:updateValue:targets:{"selected":["web","mobile","desktop"]}',
      'form-field-control-multiselect:updateValue:targets:{"selected":["mobile","desktop"]}',
    ]);
    expect(app.accessibility("id:form-field-control-multiselect-option-0")).toMatchObject({ role: "button", pressed: "false" });
  });

  test("Other keeps a multiselect's picks and opens a focused answer field", async () => {
    const app = await openUnit("form-field-control");
    expect(app.count("id:form-field-control-multiselect-text")).toBe(0);
    await app.press("id:form-field-control-multiselect-other");
    expect(calls(app, "form-field-control-multiselect:updateValue:")).toEqual(['form-field-control-multiselect:updateValue:targets:{"custom":true,"selected":["web","mobile"]}']);
    expect(app.count("id:form-field-control-multiselect-text")).toBe(1);
  });

  test("a custom single answer shows its text and no option selected", async () => {
    const app = await openUnit("form-field-control");
    expect(app.value("id:form-field-control-custom-text")).toBe("Deno with the node compatibility flag");
    expect(app.accessibility("id:form-field-control-custom-option-0")?.pressed).toBe("false");
    expect(app.accessibility("id:form-field-control-custom-other")?.pressed).toBe("true");
  });

  test("the boolean row toggles its value", async () => {
    const app = await openUnit("form-field-control");
    await app.press("id:form-field-control-boolean-boolean");
    await app.press("id:form-field-control-boolean-boolean");
    expect(calls(app, "form-field-control-boolean:updateValue:")).toEqual([
      'form-field-control-boolean:updateValue:confirm:{"boolean":true}',
      'form-field-control-boolean:updateValue:confirm:{"boolean":false}',
    ]);
    expect(app.accessibility("id:form-field-control-boolean-on-boolean")?.checked).toBe("true");
  });

  test("a number field passes a parsed number, and null for text that is not one", async () => {
    const app = await openUnit("form-field-control");
    expect(app.value("id:form-field-control-number-number")).toBe("0.25");
    await app.clear("id:form-field-control-integer-number");
    await app.type("id:form-field-control-integer-number", "3");
    expect(calls(app, "form-field-control-integer:updateValue:").at(-1)).toBe('form-field-control-integer:updateValue:retries:{"number":3}');
    await app.type("id:form-field-control-integer-number", "x");
    expect(calls(app, "form-field-control-integer:updateValue:").at(-1)).toBe('form-field-control-integer:updateValue:retries:{"number":null}');
  });

  test("a responding field takes no presses", async () => {
    const app = await openUnit("form-field-control");
    expect(app.enabled("id:form-field-control-responding-option-0")).toBe(false);
    expect(calls(app, "form-field-control-responding:")).toEqual([]);
  });

  test("the external link is a link named Open link", async () => {
    const app = await openUnit("form-field-control");
    const link = app.accessibility("id:form-field-control-external-link");
    expect({ role: link?.role, label: link?.label }).toEqual({ role: "link", label: "Open link" });
    await app.press("id:form-field-control-external-link");
    expect(app.openedUrls()).toEqual(["https://example.com/docs"]);
  });

  test("the text field placeholder is the field's own, else Your answer", async () => {
    const app = await openUnit("form-field-control");
    expect(app.accessibility("id:form-field-control-placeholder-text")?.label).toBe("feature/name");
    expect(app.accessibility("id:form-field-control-text-text")?.label).toBe("Your answer");
  });

  test("Enter in the answer field sends, with and without the shortcut, and Shift+Enter adds a line", async () => {
    const app = await openUnit("form-field-control");
    await app.type("id:form-field-control-text-text", "First line");
    await app.keyboard.press("shift+enter");
    expect(calls(app, "form-field-control-text:onTextEnter:")).toEqual([]);
    await app.keyboard.press("enter");
    await app.keyboard.press("ctrl+enter");
    expect(calls(app, "form-field-control-text:onTextEnter:")).toEqual(["form-field-control-text:onTextEnter:plain", "form-field-control-text:onTextEnter:shortcut"]);
  });

  test("a mostly right-to-left field lays out right to left", async () => {
    const app = await openUnit("form-field-control");
    const frame = app.layout("id:form-field-control-rtl");
    const label = app.layout("id:form-field-control-rtl >> text:اختر اللغة");
    expect((label?.x ?? 0) + (label?.width ?? 0)).toBeGreaterThan((frame?.x ?? 0) + (frame?.width ?? 0) - 20);
  });

  for (const id of ["form-field-control-text", "form-field-control-custom"]) {
    test(`a long answer grows to ten lines and scrolls, then shrinks back to two when cleared and typed again (${id})`, async () => {
      const app = await openUnit("form-field-control");
      const field = `id:${id}-text`;
      await app.clear(field);
      await app.type(field, "Long answer\n".repeat(20));
      expect(app.layout(field)?.height).toBe(200);
      await app.type(field, "x");
      expect(app.layout(field)?.height).toBe(200);
      await app.clear(field);
      expect(app.value(field)).toBe("");
      expect(app.layout(field)?.height).toBe(40);
      await app.type(field, "A revised answer");
      expect(app.value(field)).toBe("A revised answer");
      expect(calls(app, `${id}:updateValue:`).at(-1)).toContain('{"text":"A revised answer"}');
      expect(app.layout(field)?.height).toBe(40);
    });
  }
});
