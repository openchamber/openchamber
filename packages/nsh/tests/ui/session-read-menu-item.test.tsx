import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sessionReadMenuItemStates, sessionReadShortcutStates } from "../../src/ui/session-read-menu-item.states";
import reactDark from "../../units/session-read-menu-item/react.dark.layout.json";
import reactLight from "../../units/session-read-menu-item/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const read = "session-read-menu-item-read";
const unread = "session-read-menu-item-unread";
const touch = "session-read-menu-item-touch";
const disabled = "session-read-menu-item-disabled";
const makeRead = "تعليم كمقروءة";
const makeUnread = "تعليم كغير مقروءة";
const unreadHint = "إعادة علامة غير المقروءة لتتذكر الرجوع إليها. تختفي عند فتح الجلسة في المرة القادمة.";
const readHint = "إزالة علامة غير المقروءة دون فتح الجلسة.";
const shortcut = "⁨Alt⁩ + نقرة";

type ReferenceNode = {
  testID: string | null;
  text: string | null;
  bounds: { height: number };
  background: string | null;
  states?: { hover?: { background: string | null } };
};

describe("SessionReadMenuItem", () => {
  for (const [colorScheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`visible rows and shortcut frames match React's height, fill and text in ${colorScheme}`, async () => {
      const nodes: ReferenceNode[] = react.nodes;
      const isMac = nodes.some(({ text }) => text?.includes("⌥"));
      const app = await openUnit("session-read-menu-item", { platform: isMac ? "macos" : "linux", colorScheme });
      await app.waitFor(`id:${read}`);
      const visible = [
        ...sessionReadMenuItemStates.flatMap(({ id, session }) => session === "read" || session === "unread" ? [id] : []),
        ...sessionReadShortcutStates.map(({ id }) => id),
      ];
      const texts = app.texts().join("");
      for (const id of visible) {
        const expected = nodes.find((node) => node.testID === id);
        expect(expected?.testID).toBe(id);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected?.bounds.height, fill: expected?.background,
        });
        expect(expected?.text).toBeTruthy();
        if (expected?.text) expect(texts).toContain(expected.text);
      }

      for (const { id, session } of sessionReadMenuItemStates) {
        if (session === "read" || session === "unread") continue;
        expect(nodes.some((node) => node.testID === id)).toBe(false);
        expect(app.count(`id:${id}`)).toBe(0);
      }
    });
  }

  test("gives each menu item the translated action, and omits the shortcut on touch", async () => {
    const app = await openUnit("session-read-menu-item", { platform: "linux" });
    await app.waitFor(`id:${read}`);
    for (const state of sessionReadMenuItemStates) {
      if (state.session !== "read" && state.session !== "unread") continue;
      const label = state.session === "read" ? makeUnread : makeRead;
      expect(app.accessibility(`id:${state.id}`)).toMatchObject({
        role: "menuitem",
        name: label,
        disabled: state.disabled === true,
      });
    }
    expect(app.shows(`id:${touch} >> text:${shortcut}`)).toBe(false);
  });

  test("a press toggles the requested session exactly once in either direction", async () => {
    const app = await openUnit("session-read-menu-item", { platform: "linux" });
    await app.waitFor(`id:${read}`);
    await app.press(`id:${read}`);
    expect(probeCount(app, `toggle:${read}:false`)).toBe(1);
    expect(probeCount(app, `toggle:${read}:true`)).toBe(0);
    expect(app.accessibility(`id:${read}`)?.name).toBe(makeRead);
    await app.press(`id:${unread}`);
    expect(probeCount(app, `toggle:${unread}:true`)).toBe(1);
    expect(probeCount(app, `toggle:${unread}:false`)).toBe(0);
    expect(app.accessibility(`id:${unread}`)?.name).toBe(makeUnread);
  });

  test("the disabled item stays read and does not dispatch a toggle", async () => {
    const app = await openUnit("session-read-menu-item", { platform: "linux" });
    await app.waitFor(`id:${disabled}`);
    await expect(app.press(`id:${disabled}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, `toggle:${disabled}:false`)).toBe(0);
    expect(app.accessibility(`id:${disabled}`)?.name).toBe(makeUnread);
  });

  for (const key of ["enter", "space"]) {
    test(`Tab highlights the item without opening its hint, and ${key} activates it once`, async () => {
      const app = await openUnit("session-read-menu-item", { platform: "macos", clock: {} }, { locale: "en" });
      await app.waitFor(`id:${read}`);
      await app.keyboard.press("tab");
      const nodes: ReferenceNode[] = reactLight.nodes;
      const hover = nodes.find((node) => node.testID === read)?.states?.hover?.background;
      expect(hover).toBeTruthy();
      expectReactBox({ id: read, hover: app.viewStyle(`id:${read}`)?.backgroundColor ?? null }, { id: read, hover });
      await app.clock?.runFor(600);
      expect(app.texts()).not.toContain("Show it as unread so you remember to come back. The mark clears the next time you open the session.");
      await app.keyboard.press(key);
      expect(probeCount(app, `toggle:${read}:false`)).toBe(1);
      expect(app.accessibility(`id:${read}`)?.name).toBe("Mark as read");
    });
  }

  test("hover reveals the hint for the current action after 500 ms and leaving dismisses it", async () => {
    const app = await openUnit("session-read-menu-item", { platform: "macos", clock: {} });
    await app.waitFor(`id:${read}`);
    await app.hover(`id:${read}`);
    await app.clock?.runFor(400);
    expect(app.texts()).not.toContain(unreadHint);
    await app.waitFor(`text:${unreadHint}`);
    await app.hover("id:session-read-menu-item-shortcut");
    await app.waitUntil(() => !app.texts().includes(unreadHint));
    await app.hover(`id:${unread}`);
    await app.waitFor(`text:${readHint}`);
    expect(probeCount(app, `toggle:${unread}:true`)).toBe(0);
  });
});
