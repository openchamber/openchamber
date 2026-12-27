import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { draftsHerePickerStates } from "../../src/ui/drafts-here-picker.states";
import interactions from "../../units/drafts-here-picker/interactions.json";
import reactDark from "../../units/drafts-here-picker/react.dark.layout.json";
import reactLight from "../../units/drafts-here-picker/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const desktop = "drafts-here-picker-desktop";
const mobile = "drafts-here-picker-mobile";
const control = (id: string) => `id:${id}`;
const openState = (state: string) => openUnit("drafts-here-picker", {}, { state });
const keyboard = new Map([["Tab", "tab"], ["Escape", "escape"], ["ArrowDown", "down"], ["Enter", "enter"]]);
type InteractionStep = { press?: string; hover?: string; key?: string; waitFor?: string };

async function play(app: App, steps: readonly InteractionStep[]) {
  for (const step of steps) {
    if (step.press) await app.press(control(step.press));
    if (step.hover) await app.hover(control(step.hover));
    if (step.key) await app.keyboard.press(keyboard.get(step.key) ?? step.key);
    if (step.waitFor) {
      await app.waitFor(control(step.waitFor));
      checkControl(app, step.waitFor);
    }
  }
}

describe("DraftsHerePicker", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("drafts-here-picker", { colorScheme: scheme });
      for (const { id } of draftsHerePickerStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("drafts-here-picker");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("labels the single and plural triggers and shows no control outside the matching project draft", async () => {
    const single = "drafts-here-picker-single";
    for (const [id, name] of [[single, "1 draft"], [desktop, "3 drafts"], [mobile, "3 drafts"]] as const) {
      const app = await openState(id);
      expect(app.accessibility(control(id))).toMatchObject({ role: "button", name, disabled: false });
    }

    for (const suffix of ["empty", "mobile-empty", "chat", "session", "closed-draft", "other-runtime"]) {
      const id = `drafts-here-picker-${suffix}`;
      const app = await openState(id);
      expect(app.count(control(id))).toBe(0);
      await expect(app.press(control(id))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
      expect(probeCount(app, `${id}:open`)).toBe(0);
      expect(probeCount(app, "open:newest")).toBe(0);
    }
  });

  test("orders matching drafts newest first and labels attachment-only drafts", async () => {
    const id = "drafts-here-picker-desktop-open";
    const app = await openState(id);
    const newest = control(`${id}-row-newest`);
    const attachment = control(`${id}-row-attachment`);
    const attachments = control(`${id}-row-attachments`);
    await app.waitFor(newest);
    expect(app.count(control(`${id}-row-current`))).toBe(0);
    expect(app.count(control(`${id}-row-other`))).toBe(0);
    expect(app.accessibility(newest)?.role).toBe("menuitem");
    expect(app.accessibility(newest)?.name).not.toContain("Second line");
    expect(app.accessibility(attachment)).toMatchObject({ role: "menuitem", name: "Draft with 1 attachment 7m" });
    expect(app.accessibility(attachments)).toMatchObject({ role: "menuitem", name: "Draft with 2 attachments 9m" });
    expect((app.layout(newest)?.y ?? 0) < (app.layout(attachment)?.y ?? 0)).toBe(true);
    expect((app.layout(attachment)?.y ?? 0) < (app.layout(attachments)?.y ?? 0)).toBe(true);
    await expect(app.press(control(`${id}-row-newest-discard`))).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, "discard:newest")).toBe(0);
  });

  test("Ctrl+N and Ctrl+P move the highlight and Escape returns to the trigger", async () => {
    const app = await openState(desktop);
    await app.press(control(desktop));
    await app.keyboard.press("ctrl+n");
    await app.waitFor(control(`${desktop}-row-newest-discard`));
    await app.keyboard.press("ctrl+n");
    await app.waitFor(control(`${desktop}-row-attachment-discard`));
    await app.keyboard.press("ctrl+p");
    await app.waitFor(control(`${desktop}-row-newest-discard`));
    await app.keyboard.press("escape");
    await app.waitFor(control(`${desktop}-heading`), { state: "gone" });

    // A menu the keyboard opened gives the focus back, so Enter alone opens it again.
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    await app.waitFor(control(`${desktop}-heading`));
    await app.keyboard.press("escape");
    await app.waitFor(control(`${desktop}-heading`), { state: "gone" });
    await app.keyboard.press("enter");
    await app.waitFor(control(`${desktop}-heading`));
  });

  test("the long menu scrolls to the last draft by keyboard", async () => {
    const id = "drafts-here-picker-overflow";
    const app = await openState(id);
    const last = control(`${id}-row-extra-11`);
    await app.waitFor(control(`${id}-heading`));
    await app.keyboard.press("end");
    await app.waitFor(`${last}-discard`);
  });

  test("the RTL fixture mirrors the trigger and translates the count and heading", async () => {
    const id = "drafts-here-picker-rtl";
    const app = await openState(id);
    await app.waitFor(control(`${id}-heading`));
    expect(app.accessibility(control(id))?.name).toBe("المسودات: 3");
    expect(app.texts()).toContain("المسودات هنا");
    expect(app.layout(control(id))?.x).toBe(app.layout(control(`${id}-frame`))?.x);
  });

  test("the mobile trigger gives a finger 36 px and stays 28 px tall for a mouse", async () => {
    const heightOn = async (platform: "ios" | "macos") => {
      const app = await openUnit("drafts-here-picker", { platform, width: 390, height: 844 }, { state: mobile });
      return app.layout(control(mobile))?.height;
    };
    expect(await heightOn("ios")).toBe(36);
    expect(await heightOn("macos")).toBe(28);
  });

  test("the open mobile sheet has the translated heading and no discard control", async () => {
    const id = "drafts-here-picker-mobile-open";
    const app = await openState(id);
    await app.waitFor(control(`${id}-row-attachment`));
    expect(app.accessibility("id:panel-title")).toMatchObject({ role: "header", name: "Drafts here" });
    expect(app.accessibility("id:panel-close")).toMatchObject({ role: "button", name: "Close" });
    expect(app.accessibility(control(`${id}-row-attachment`))).toMatchObject({ role: "button", name: "Draft with 1 attachment 7m" });
    expect(app.count(control(`${id}-row-attachment-discard`))).toBe(0);
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openState(interaction.from);
      await play(app, interaction.steps);

      const closes = interaction.steps.some((step: InteractionStep) =>
        step.key === "Escape" || step.key === "Enter" ||
        step.press === "panel-close" || step.press === "panel-overlay" ||
        step.press === `${interaction.from}-row-newest`,
      );
      const selects = interaction.steps.some((step: InteractionStep) => step.key === "Enter" || step.press === `${interaction.from}-row-newest`);
      const discards = interaction.steps.some((step) => step.press === `${desktop}-row-newest-discard`);
      if (closes) await app.waitFor(control(`${interaction.from}-row-newest`), { state: "gone" });
      if (discards) {
        await app.waitFor(control(`${desktop}-row-newest`), { state: "gone" });
        expect(app.accessibility(control(desktop))?.expanded).toBe(true);
      }
      // Opening "newest" leaves the current draft behind, which then joins the list, so only a discard makes it shorter.
      if (selects || discards) expect(app.accessibility(control(interaction.from))?.name).toBe(discards ? "2 drafts" : "3 drafts");
      expect(probeCount(app, `${interaction.from}:open`)).toBe(interaction.id === "desktop-hover-tooltip" ? 0 : 1);
      expect(probeCount(app, `${interaction.from}:close`)).toBe(closes ? 1 : 0);
      expect(probeCount(app, "open:newest")).toBe(selects ? 1 : 0);
      expect(probeCount(app, "discard:newest")).toBe(discards ? 1 : 0);
    });
  }
});

function checkControl(app: App, id: string) {
  const node = app.accessibility(control(id));
  if (id.endsWith("-discard")) expect(node).toMatchObject({ role: "button", name: "Discard draft" });
  else if (id === "panel-close") expect(node).toMatchObject({ role: "button", name: "Close" });
  else if (id.includes("-row-")) {
    expect(node?.role).toBe(id.startsWith(mobile) ? "button" : "menuitem");
    expect(node?.name).toBeTruthy();
  }
}
