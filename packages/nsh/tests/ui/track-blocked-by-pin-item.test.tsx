import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { trackBlockedByPinItemStates } from "../../src/ui/track-blocked-by-pin-item.states";
import reactDark from "../../units/track-blocked-by-pin-item/react.dark.layout.json";
import reactLight from "../../units/track-blocked-by-pin-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const base = "track-blocked-by-pin-item-base";
const touch = "track-blocked-by-pin-item-touch";
const label = "Відстежувати як у роботі";
const inlineHint = "Увімкніть «Закріплене може бути в роботі» в меню вигляду.";
const hoverHint = "Закріплені сесії не потрапляють у «В роботі». Щоб змінити це, увімкніть «Також у роботі» біля закріплених у «Налаштувати секції».";

describe("TrackBlockedByPinItem", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every row has React's height and fill (${scheme})`, async () => {
      const app = await openUnit("track-blocked-by-pin-item", { colorScheme: scheme });
      await app.waitFor(`id:${base}`);
      for (const { id } of trackBlockedByPinItemStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React row: ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("track-blocked-by-pin-item");
    await app.waitFor(`id:${base}`);
    const texts = app.texts();
    expect(texts).toContain(label);
    expect(texts).toContain(inlineHint);
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the row is a disabled menu item and names its inline reason on touch", async () => {
    const app = await openUnit("track-blocked-by-pin-item");
    await app.waitFor(`id:${base}`);
    for (const { id, props } of trackBlockedByPinItemStates) {
      expect(app.accessibility(`id:${id}`)).toMatchObject({
        role: "menuitem",
        name: props.touch ? `${label} ${inlineHint}` : label,
        disabled: true,
      });
      expect(app.shows(`id:${id}-inline-hint`)).toBe(props.touch);
      await expect(app.press(`id:${id}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(probeCount(app, `select:${id}`)).toBe(0);
    }
  });

  test("keyboard navigation skips the disabled action inside the native menu", async () => {
    const app = await openUnit("track-blocked-by-pin-item", {}, { keyboard: "true" });
    await app.waitFor("id:track-blocked-by-pin-item-keyboard-row");
    await app.keyboard.press("down");
    await app.keyboard.press("down");
    expect(app.texts()).not.toContain(hoverHint);
    await app.keyboard.press("enter");
    expect(probeCount(app, "keyboard-before")).toBe(0);
    expect(probeCount(app, "keyboard-blocked")).toBe(0);
    expect(probeCount(app, "keyboard-after")).toBe(1);
  });

  test("pointer hover reveals the desktop reason after 500 ms; touch keeps only the inline reason", async () => {
    const app = await openUnit("track-blocked-by-pin-item", { clock: {} });
    await app.waitFor(`id:${base}`);
    expect(app.texts()).not.toContain(hoverHint);
    await app.hover(`id:${base}-hint-trigger`);
    await app.clock?.runFor(450);
    expect(app.texts()).not.toContain(hoverHint);
    await app.waitFor(`text:${hoverHint}`);
    await app.hover(`id:${touch}-frame`);
    await app.clock?.runFor(700);
    expect(app.texts()).not.toContain(hoverHint);
    expect(app.shows(`id:${touch}-inline-hint`)).toBe(true);
  });
});
