import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { LEAD_BOT_KEYS, LEAD_COLOR_KEYS } from "@/lib/leadAvatar";
import type { LeadAvatar } from "@/lib/leadAvatar";

import { t } from "../../src/lib/i18n";
import { LEAD_AVATAR, LEAD_MARK_AT, leadAppearanceStates, leadPickProbe, leadSession } from "../../src/ui/lead-appearance.states";
import reactDark from "../../units/lead-appearance/react.dark.layout.json";
import reactLight from "../../units/lead-appearance/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ID = "lead-appearance-popover";
const picker = (id = ID) => `id:${id}-picker`;
const symbol = (key: string, id = ID) => `${picker(id)}-symbol-${key}`;
const color = (part: string, id = ID) => `${picker(id)}-color-${part}`;
const pick = (avatar: LeadAvatar, id = ID) => leadPickProbe(id, leadSession.id, LEAD_MARK_AT, avatar);
const calls = (storage: Record<string, string>, id = ID) =>
  (storage.__probe__ ?? "").split("\n").filter((call) => call.startsWith(`${id}:pick:`));
const swatches = ["empty", ...LEAD_COLOR_KEYS.map((key) => `preset-${key}`), "custom"];
const ids = [
  `${ID}-frame`, `${ID}-anchor`, `${ID}-popover`, `${ID}-picker`, `${ID}-picker-shuffle`, `${ID}-picker-color`, `${ID}-picker-symbols`,
  `${ID}-picker-color-label`, `${ID}-picker-symbol-label`,
  ...swatches.map((key) => `${ID}-picker-color-${key}`), `${ID}-picker-color-hex`,
  ...LEAD_BOT_KEYS.map((key) => `${ID}-picker-symbol-${key}`),
];

describe("LeadAppearanceHost", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches every required React box, fill and text in ${scheme}`, async () => {
      const app = await openUnit("lead-appearance", { colorScheme: scheme });
      await app.waitFor(picker());
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const actual = app.layout(`id:${id}`);
        if (!expected || !actual) throw new Error(`Missing ${id} from ${expected ? "NSH" : "React"}`);
        expectReactBox({ id: expected?.testID, height: actual.height }, { id: expected?.testID, height: expected.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
      }
      const actual = app.texts();
      for (const key of ["sessions.leadAppearance.color", "sessions.leadAppearance.symbol", "sessions.leadAppearance.shuffle"] as const) {
        const text = t(key);
        expect(react.nodes.some((node: { text?: string }) => node.text === text)).toBe(true);
        expect(actual).toContain(text);
      }
      const anchor = app.layout(`id:${ID}-anchor`)!;
      expect(app.layout(`id:${ID}-popover`)?.y).toBe(anchor.y + anchor.height + 6);
    });
  }

  test("the picker controls have React's names, roles and enabled states", async () => {
    const app = await openUnit("lead-appearance");
    await app.waitFor(picker());
    expect(app.accessibility(`id:${ID}-popover`)).toMatchObject({
      role: "dialog", name: t("sessions.leadAppearance.title"),
    });
    expect(app.accessibility(`${picker()}-shuffle`)).toMatchObject({
      role: "button", name: t("sessions.leadAppearance.shuffle"), disabled: false,
    });
    for (const key of LEAD_BOT_KEYS) {
      expect(app.accessibility(symbol(key))).toMatchObject({
        role: "button", name: t(`sessions.leadAppearance.bot.${key}`), disabled: false,
        pressed: key === LEAD_AVATAR.icon ? "true" : "false",
      });
    }
    for (const [key, name] of [
      ["empty", t("sessions.leadAppearance.colorNone")],
      ...LEAD_COLOR_KEYS.map((key) => [`preset-${key}`, t(`sessions.leadAppearance.colorToken.${key}`)]),
      ["custom", t("sessions.leadAppearance.colorCustomAria")],
    ]) {
      expect(app.accessibility(color(key))).toMatchObject({
        role: "button", name, disabled: false, pressed: key === "preset-keyword" ? "true" : "false",
      });
    }
    expect(app.accessibility(color("hex"))).toMatchObject({ name: t("sessions.leadAppearance.colorHexAria"), disabled: false });
    expect(app.value(color("hex"))).toBe("");
  });

  test("hover shows the symbol name without changing or saving anything", async () => {
    const app = await openUnit("lead-appearance", { platform: "linux" });
    await app.waitFor(picker());
    await app.hover(symbol("cat"));
    await app.waitFor(`${picker()}-tooltip-cat`);
    expect(app.texts()).toContain(t("sessions.leadAppearance.bot.cat"));
    expect(app.accessibility(symbol("cat"))?.pressed).toBe("false");
    expect(calls(app.storage())).toEqual([]);
  });

  test("picking a different symbol preserves the color; picking the selected symbol is a no-op", async () => {
    const app = await openUnit("lead-appearance");
    await app.waitFor(picker());
    await app.press(symbol("wizard"));
    expect(calls(app.storage())).toEqual([]);
    await app.press(symbol("cat"));
    expect(calls(app.storage())).toEqual([pick({ icon: "cat", color: "keyword" })]);
    expect(app.accessibility(symbol("wizard"))?.pressed).toBe("false");
    expect(app.accessibility(symbol("cat"))?.pressed).toBe("true");
  });

  test("Tab leaves the hex field for Shuffle and the first symbol; Enter and Space activate the focused symbol", async () => {
    const app = await openUnit("lead-appearance");
    await app.waitFor(picker());
    await app.type(color("hex"), "");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.waitFor(`${picker()}-tooltip-antenna`);
    expect(app.texts()).toContain(t("sessions.leadAppearance.bot.antenna"));
    await app.keyboard.press("enter");
    await app.keyboard.press("tab");
    await app.waitFor(`${picker()}-tooltip-wizard`);
    await app.keyboard.press("space");
    expect(calls(app.storage())).toEqual([pick({ icon: "antenna", color: "keyword" }), pick(LEAD_AVATAR)]);
  });

  test("Shuffle saves once with a different avatar from the built-in choices", async () => {
    const app = await openUnit("lead-appearance");
    await app.waitFor(picker());
    await app.press(`${picker()}-shuffle`);
    expect(calls(app.storage())).toEqual([pick({ icon: "antenna", color: "keyword" })]);
    expect(app.accessibility(symbol("antenna"))?.pressed).toBe("true");
  });

  test("picking or clearing a color preserves the symbol, with no duplicate save for the current color", async () => {
    const app = await openUnit("lead-appearance");
    await app.waitFor(picker());
    await app.press(color("preset-keyword"));
    await app.press(color("preset-string"));
    await app.press(color("empty"));
    expect(calls(app.storage())).toEqual([pick({ icon: "wizard", color: "string" }), pick({ icon: "wizard", color: null })]);
    expect(app.accessibility(color("empty"))?.pressed).toBe("true");
    expect(app.accessibility(symbol("wizard"))?.pressed).toBe("true");
  });

  test("hex commits on Enter or blur, lowercases valid values and ignores invalid ones", async () => {
    const app = await openUnit("lead-appearance");
    await app.waitFor(picker());
    await app.type(color("hex"), "#ABCDEF");
    await app.keyboard.press("enter");
    expect(app.value(color("hex"))).toBe("#abcdef");
    expect(app.accessibility(color("custom"))?.pressed).toBe("true");
    expect(calls(app.storage())).toEqual([pick({ icon: "wizard", color: "#abcdef" })]);

    const invalid = await openUnit("lead-appearance");
    await invalid.waitFor(picker());
    await invalid.type(color("hex"), "#ABC");
    await invalid.keyboard.press("enter");
    await invalid.keyboard.press("tab");
    expect(invalid.value(color("hex"))).toBe("#ABC");
    expect(calls(invalid.storage())).toEqual([]);

    const blur = await openUnit("lead-appearance");
    await blur.waitFor(picker());
    await blur.type(color("hex"), "#654321");
    await blur.keyboard.press("tab");
    expect(blur.value(color("hex"))).toBe("#654321");
    expect(calls(blur.storage())).toEqual([pick({ icon: "wizard", color: "#654321" })]);
  });

  test("after a color is pressed, Escape and a press outside still close the picker once", async () => {
    for (const leave of ["escape", "outside"]) {
      const app = await openUnit("lead-appearance");
      await app.waitFor(picker());
      await app.press(color("preset-string"));
      expect(app.count(picker())).toBe(1);
      if (leave === "escape") await app.keyboard.press("escape");
      else await app.press(`id:${ID}-anchor`);
      await app.waitFor(picker(), { state: "gone" });
      expect(probeCount(app, `${ID}:close`)).toBe(1);
    }
  });

  test("Escape closes once and returns keyboard focus; a press outside also dismisses", async () => {
    const app = await openUnit("lead-appearance");
    await app.waitFor(picker());
    await app.type(color("hex"), "");
    const focusCount = probeCount(app, `${ID}:anchor-focus`);
    await app.keyboard.press("escape");
    await app.waitFor(picker(), { state: "gone" });
    expect(probeCount(app, `${ID}:close`)).toBe(1);
    expect(probeCount(app, `${ID}:anchor-focus`)).toBe(focusCount + 1);

    const outside = await openUnit("lead-appearance");
    await outside.waitFor(picker());
    await outside.press(`id:${ID}-anchor`);
    await outside.waitFor(picker(), { state: "gone" });
    expect(probeCount(outside, `${ID}:close`)).toBe(1);
  });

  for (const state of leadAppearanceStates.filter(({ surface }) => surface)) {
    test(`${state.id} uses the titled sheet and its close button`, async () => {
      const { id } = state;
      const app = await openUnit("lead-appearance", { width: state.width }, { state: id });
      await app.waitFor(picker(id));
      expect(app.shows(`id:${id}-popover`)).toBe(false);
      expect(app.texts()).toContain(t("sessions.leadAppearance.title"));
      expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: t("dialog.common.actions.close"), disabled: false });
      await app.press("id:panel-close");
      await app.waitFor(picker(id), { state: "gone" });
      expect(probeCount(app, `${id}:close`)).toBe(1);
    });
  }

  test("Escape also dismisses the phone sheet once", async () => {
    const id = "lead-appearance-sheet";
    const app = await openUnit("lead-appearance", { width: 390 }, { state: id });
    await app.waitFor(picker(id));
    await app.keyboard.press("escape");
    await app.waitFor(picker(id), { state: "gone" });
    expect(probeCount(app, `${id}:close`)).toBe(1);
  });

  for (const state of leadAppearanceStates.filter(({ request, held }) => request || held === "unmarked" || held === "remarked")) {
    test(`${state.id} never opens a picker`, async () => {
      const { id } = state;
      const app = await openUnit("lead-appearance", {}, { state: id });
      await app.waitFor(`id:${id}-anchor`);
      expect(app.shows(picker(id))).toBe(false);
      expect(app.shows(`id:${id}-popover`)).toBe(false);
      expect(app.shows(`id:${id}-sheet`)).toBe(false);
    });
  }

  test("the held session overrides the request; an optimistic avatar overrides the stored one", async () => {
    const none = "lead-appearance-no-color";
    const empty = await openUnit("lead-appearance", {}, { state: none });
    await empty.waitFor(picker(none));
    expect(empty.accessibility(symbol("halo", none))?.pressed).toBe("true");
    expect(empty.accessibility(color("empty", none))?.pressed).toBe("true");
    expect(empty.value(color("hex", none))).toBe("");

    const custom = "lead-appearance-custom-color";
    const optimistic = await openUnit("lead-appearance", {}, { state: custom });
    await optimistic.waitFor(picker(custom));
    expect(optimistic.accessibility(symbol("cat", custom))?.pressed).toBe("true");
    expect(optimistic.value(color("hex", custom))).toBe("#123456");
    await optimistic.press(symbol("cat", custom));
    expect(calls(optimistic.storage(), custom)).toEqual([]);
    await optimistic.press(symbol("wizard", custom));
    expect(calls(optimistic.storage(), custom)).toEqual([pick({ icon: "wizard", color: "#123456" }, custom)]);
  });

  test("narrow is viewport-capped; Arabic opens inline-end and mirrors the grid", async () => {
    const narrow = "lead-appearance-narrow";
    const small = await openUnit("lead-appearance", { width: 320 }, { state: narrow });
    await small.waitFor(picker(narrow));
    expect(small.layout(`id:${narrow}-popover`)?.width).toBe(288);

    const rtl = "lead-appearance-rtl";
    const arabic = await openUnit("lead-appearance", { width: 560 }, { state: rtl });
    await arabic.waitFor(picker(rtl));
    expect(arabic.accessibility(symbol("wizard", rtl))?.name).toBe("ساحر");
    expect(arabic.layout(symbol("antenna", rtl))!.x).toBeGreaterThan(arabic.layout(symbol("cat", rtl))!.x);
    const popup = arabic.layout(`id:${rtl}-popover`)!;
    expect(popup.x + popup.width + 6).toBe(arabic.layout(`id:${rtl}-anchor`)?.x);
  });

  test("failed saves leave the stored selection and show React's error toast", async () => {
    const id = "lead-appearance-save-error";
    const app = await openUnit("lead-appearance", {}, { state: id });
    await app.waitFor(picker(id));
    await app.press(symbol("cat", id));
    expect(calls(app.storage(), id)).toEqual([pick({ icon: "cat", color: "keyword" }, id)]);
    expect(app.accessibility(symbol("wizard", id))?.pressed).toBe("true");
    expect(app.accessibility(symbol("cat", id))?.pressed).toBe("false");
    expect(app.texts()).toContain(t("sessions.leadAppearance.failed"));
  });
});
