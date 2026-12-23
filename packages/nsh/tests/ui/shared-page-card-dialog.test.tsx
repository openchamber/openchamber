import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sharedPageCardDialogState, sharedPageCardDialogStates } from "../../src/ui/shared-page-card-dialog.states";
import theme from "../../theme/themes/openchamber.theme.json";
import interactions from "../../units/shared-page-card-dialog/interactions.json";
import reactDark from "../../units/shared-page-card-dialog/react.dark.layout.json";
import reactLight from "../../units/shared-page-card-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "shared-page-card-dialog";
const base = sharedPageCardDialogStates[0].id;

const fallbackNames = new Map([
  [`${unit}-loading`, "Shared page · pages.example.test"],
  [`${unit}-rtl`, "صفحة مشتركة · \u2068pages.example.test\u2069"],
]);

function openState(id: string) {
  const { width, height } = sharedPageCardDialogState(id);
  return openUnit(unit, { width, height, reducedMotion: true }, { state: id });
}

describe("SharedPageCardDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches the React modal and controls in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme, reducedMotion: true });
      for (const id of [base, `${base}-close`, `${base}-backdrop`, `${base}-open`]) {
        const node = react.nodes.find((entry: { testID: string | null }) => entry.testID === id);
        expect(node).toBeDefined();
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node?.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node?.background });
        if (node?.text && id === `${base}-open`) expect(app.texts()).toContain(node.text);
      }
    });
  }

  for (const { id, locale, direction, width, height, props } of sharedPageCardDialogStates) {
    test(`${id} has the expected dialog and accessible controls`, async () => {
      const app = await openState(id);
      if (!props.reference) {
        expect(app.count("role:dialog")).toBe(0);
        expect(app.count(`id:${id}-close`)).toBe(0);
        expect(app.accessibility(`id:${id}-open`)).toMatchObject({ role: "button", name: "Open", disabled: false });
        expect(probeCount(app, `${id}:close`)).toBe(0);
        return;
      }
      await app.waitFor(`id:${id}`);
      expect(app.accessibility("role:dialog")).toMatchObject({
        role: "dialog",
        name: props.reference.title ?? fallbackNames.get(id),
      });
      expect(app.accessibility(`id:${id}-close`)).toMatchObject({
        role: "button",
        name: locale === "ar" ? "إغلاق" : "Close",
        disabled: false,
      });
      const popup = app.layout(`id:${id}`);
      const button = app.layout(`id:${id}-close`);
      expect(popup?.width).toBe(props.bottomSheet ? width : Math.min(448, width - 32));
      if (props.bottomSheet) expect((popup?.y ?? 0) + (popup?.height ?? 0)).toBe(height);
      expect(button?.y).toBe((popup?.y ?? 0) + 10);
      expect(button?.x).toBe(direction === "rtl" ? (popup?.x ?? 0) + 10 : (popup?.x ?? 0) + (popup?.width ?? 0) - 38);
      expect(app.texts()).toContain(
        locale === "ar" ? "تعذّرت قراءة هذا الرابط." : props.reference.receivedId ? "Reading the link" : "Couldn't read this link.",
      );
      if (props.reference.title) expect(app.texts()).not.toContain(props.reference.title);
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const { id, from, steps } = interaction;
      const app = await openState(from);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step && step.hover) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if (step.waitFor !== undefined) await app.waitFor(`id:${step.waitFor}`);
      }

      const dismissed = id.includes("dismissed");
      const reopened = id.endsWith("restored-focus");
      if (dismissed) await app.waitFor(`id:${from}`, { state: "gone" });
      if (id.endsWith("close-focused")) {
        expectReactBox({ id: `${from}-close`, hover: app.viewStyle(`id:${from}-close`)?.backgroundColor ?? null }, {
          id: `${from}-close`, hover: theme.cssVars.light["interactive-hover"],
        });
      }
      expect(app.count(`id:${from}`)).toBe(dismissed ? 0 : 1);
      expect(probeCount(app, `${from}:close`)).toBe(dismissed || reopened ? 1 : 0);
      expect(probeCount(app, `${from}:open`)).toBe(reopened ? 2 : from.endsWith("closed") ? 1 : 0);
    });
  }

  test("a press outside the popup closes the dialog once", async () => {
    const app = await openState(base);
    await app.press(`id:${base}-backdrop`, { position: { x: 8, y: 8 } });
    await app.waitFor(`id:${base}`, { state: "gone" });
    expect(probeCount(app, `${base}:close`)).toBe(1);
    expect(app.count("role:dialog")).toBe(0);
  });
});
