import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mobileSessionRenameFormId as unit, mobileSessionRenameFormStates, translatedMobileRename } from "../../src/ui/mobile-session-rename-form.states";
import interactions from "../../units/mobile-session-rename-form/interactions.json";
import reactDark from "../../units/mobile-session-rename-form/react.dark.layout.json";
import reactLight from "../../units/mobile-session-rename-form/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const selector = (state: string, part: string) => `id:${unit}-${state}-${part}`;
const savedBy = new Map([
  [`${unit}-typed-save`, "A new title"],
  [`${unit}-enter-save`, "Renamed by keyboard"],
  [`${unit}-tab-save`, "Save from the focused button"],
]);

describe("MobileSessionRenameForm", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id } of mobileSessionRenameFormStates) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
        expect(app.layout(`id:${id}`)).not.toBeNull();
      }
      for (const node of react.nodes) {
        if (!node.testID?.startsWith(`${unit}-`)) continue;
        const target = `id:${node.testID}`;
        expectReactBox({ id: node.testID, height: app.layout(target)?.height, fill: app.viewStyle(target)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(unit);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    for (const { id, props } of mobileSessionRenameFormStates) {
      expect(app.value(`id:${id}-input`)).toBe(props.initialTitle);
    }
  });

  test("names the textbox and the actions, and exposes the AI hint and disabled state", async () => {
    const app = await openUnit(unit);
    for (const { id, ai } of mobileSessionRenameFormStates) {
      expect(app.accessibility(`id:${id}-input`)).toMatchObject({ name: "Save session name" });
      expect(app.value(`id:${id}-input`)).not.toBeNull();
      expect(app.accessibility(`id:${id}-save`)).toMatchObject({ role: "button", name: "Save session name", disabled: false });
      expect(app.accessibility(`id:${id}-cancel`)).toMatchObject({ role: "button", name: "Cancel renaming session", disabled: false });
      if (ai) {
        expect(app.accessibility(`id:${id}-ai`)).toMatchObject({ role: "button", name: "Rename with AI", disabled: ai.disabled });
      } else {
        expect(app.count(`id:${id}-ai`)).toBe(0);
      }
    }
    expect(app.accessibility(selector("ai-ready", "ai"))?.description).toBe("Your Small Model reads the conversation and suggests a title.");
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit(from === translatedMobileRename.id ? `${unit}-translated` : unit);
      for (const step of steps) {
        if ("type" in step && step.type !== undefined) await app.type(`id:${step.type}`, step.text);
        else if ("press" in step && step.press !== undefined) await app.press(`id:${step.press}`);
        else if ("key" in step && step.key !== undefined) await app.keyboard.press(step.key.toLowerCase());
        else if ("hover" in step && step.hover !== undefined) await app.hover(`id:${step.hover}`);
        else if ("waitFor" in step && step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
      }
      const saved = savedBy.get(id);
      const ai = id === `${unit}-click-ai`;
      const cancels = ai || id.endsWith("-cancel");
      expect(probeCount(app, `${from}:onSubmit`)).toBe(saved === undefined ? 0 : 1);
      expect(probeCount(app, `${from}:onCancel`)).toBe(cancels ? 1 : 0);
      expect(probeCount(app, `${from}:aiRename`)).toBe(ai ? 1 : 0);
      if (saved !== undefined) {
        expect(app.texts()).toContain(saved);
        expect(probeCount(app, `${from}:submitted:${saved}`)).toBe(1);
      }
      if (id === `${unit}-focus-save`) expect(app.viewStyle(`id:${from}-save`)?.backgroundColor).toBeDefined();
    });
  }

  test("disabled AI presses keep the form open", async () => {
    const app = await openUnit(unit);
    const target = selector("ai-checking", "ai");
    await expect(app.press(target)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `${unit}-ai-checking:aiRename`)).toBe(0);
    expect(probeCount(app, `${unit}-ai-checking:onCancel`)).toBe(0);
    expect(app.shows(selector("ai-checking", "input"))).toBe(true);
  });

  test("unchanged titles cancel, and clearing a title only saves without AI", async () => {
    const app = await openUnit(unit);
    const original = app.value(selector("base", "input"));
    expect(original).toBe("Review workspace settings");
    await app.clear(selector("base", "input"));
    await app.type(selector("base", "input"), `  ${original}  `);
    await app.press(selector("base", "save"));
    expect(probeCount(app, `${unit}-base:onCancel`)).toBe(1);
    expect(probeCount(app, `${unit}-base:onSubmit`)).toBe(0);

    await app.clear(selector("ai-ready", "input"));
    await app.press(selector("ai-ready", "save"));
    expect(probeCount(app, `${unit}-ai-ready:onCancel`)).toBe(1);
    expect(probeCount(app, `${unit}-ai-ready:onSubmit`)).toBe(0);

    await app.clear(selector("compact", "input"));
    await app.press(selector("compact", "save"));
    expect(probeCount(app, `${unit}-compact:onSubmit`)).toBe(1);
    expect(probeCount(app, `${unit}-compact:onCancel`)).toBe(0);
  });

  test("the native Done action submits once", async () => {
    const app = await openUnit(unit);
    await app.type(selector("empty", "input"), "Renamed");
    await app.submit(selector("empty", "input"));
    expect(probeCount(app, `${unit}-empty:onSubmit`)).toBe(1);
    expect(app.texts()).toContain("Renamed");
  });

  test("the translated RTL row uses Arabic names on its visible controls", async () => {
    const app = await openUnit(`${unit}-translated`);
    const id = translatedMobileRename.id;
    await app.waitFor(`id:${id}-input`);
    expect(app.accessibility(`id:${id}-input`)?.name).toBe("حفظ اسم الجلسة");
    expect(app.accessibility(`id:${id}-ai`)?.name).toBe("إعادة التسمية بالذكاء الاصطناعي");
    expect(app.value(`id:${id}-input`)).toBe(translatedMobileRename.props.initialTitle);
  });

  test("IME confirmation and dismissal do not submit or cancel the rename", async () => {
    const app = await openUnit(unit);
    const input = selector("empty", "input");
    await app.compose(input, "kana");
    await app.keyboard.press("enter");
    await app.compose(input, "kana");
    await app.keyboard.press("escape");
    expect(app.shows(input)).toBe(true);
    expect(probeCount(app, `${unit}-empty:onSubmit`)).toBe(0);
    expect(probeCount(app, `${unit}-empty:onCancel`)).toBe(0);
  });
});
