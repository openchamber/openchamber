import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { appLinkConfirmDialogStates, appLinkConfirmFixtureRequest } from "../../src/ui/app-link-confirm-dialog.states";
import interactions from "../../units/app-link-confirm-dialog/interactions.json";
import reactDark from "../../units/app-link-confirm-dialog/react.dark.layout.json";
import reactLight from "../../units/app-link-confirm-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const { open, closed, narrow, rtl } = appLinkConfirmDialogStates;
const choices = ["cancel", "trust", "open"] as const;
const expectedChoices = new Map([
  ["app-link-confirm-dialog-cancelled", "cancel"],
  ["app-link-confirm-dialog-trusted", "trust"],
  ["app-link-confirm-dialog-opened", "open"],
  ["app-link-confirm-dialog-dismissed-by-close", "cancel"],
  ["app-link-confirm-dialog-dismissed-by-escape", "cancel"],
  ["app-link-confirm-dialog-dismissed-by-enter", "cancel"],
  ["app-link-confirm-dialog-trusted-by-keyboard", "trust"],
  ["app-link-confirm-dialog-opened-by-keyboard", "open"],
]);

describe("AppLinkConfirmDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights and fills in ${scheme}`, async () => {
      const app = await openUnit(open.id, { colorScheme: scheme, width: open.width, height: open.height });
      await app.waitFor(`id:${open.id}-cancel`);
      const ids = [open.id, ...["header", "description", "url", "footer", "cancel", "trust", "open", "close"].map((part) => `${open.id}-${part}`)];
      const nodes = react.nodes.filter((node: { testID: string | null }) => node.testID && ids.includes(node.testID));
      expect(nodes.map((node: { testID: string }) => node.testID).sort()).toEqual(ids.sort());
      for (const node of nodes) {
        const layout = app.layout(`id:${node.testID}`);
        expect(app.count(`id:${node.testID}`)).toBe(1);
        expect(layout).not.toBeNull();
        expectReactBox({ id: node?.testID, height: layout?.height }, { id: node?.testID, height: node.bounds.height });
        expect({ id: node.testID, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }).toEqual({
          id: node.testID, fill: node.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(open.id);
    await app.waitFor(`id:${open.id}-cancel`);
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names the dialog, describes the protocol, and labels all four controls", async () => {
    const app = await openUnit(open.id);
    const dialog = app.accessibility("role:dialog");
    expect(dialog?.name).toBe("Open this link in another application?");
    expect(dialog?.description).toBe("This chat link uses the openchamber:// protocol and will open in another application.");
    expect(app.texts()).toContain(appLinkConfirmFixtureRequest.request.url);
    for (const [part, label] of [
      ["cancel", "Cancel"],
      ["trust", "Trust and open"],
      ["open", "Open once"],
      ["close", "Close"],
    ]) {
      const control = app.accessibility(`id:${open.id}-${part}`);
      expect({ role: control?.role, name: control?.name }).toEqual({ role: "button", name: label });
      expect(app.enabled(`id:${open.id}-${part}`)).toBe(true);
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openUnit(interaction.from);
      for (const step of interaction.steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("key" in step && step.key) await app.keyboard.press(step.key.toLowerCase());
        if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
      }
      const expected = expectedChoices.get(interaction.id);
      if (expected) await app.waitFor(`id:${interaction.from}`, { state: "gone" });
      else expect(app.shows(`id:${interaction.from}`)).toBe(true);
      for (const choice of choices) expect(probeCount(app, choice)).toBe(choice === expected ? 1 : 0);
    });
  }

  test("pressing outside the popup cancels once", async () => {
    const app = await openUnit(open.id);
    await app.press(`id:${open.id}-backdrop`, { position: { x: 8, y: 8 } });
    await app.waitFor(`id:${open.id}`, { state: "gone" });
    expect(probeCount(app, "cancel")).toBe(1);
    expect(probeCount(app, "open") + probeCount(app, "trust")).toBe(0);
  });

  test("without a pending request, keyboard dismissal cannot settle a choice", async () => {
    const app = await openUnit(closed.id);
    expect(app.count("role:dialog")).toBe(0);
    await app.keyboard.press("escape");
    for (const choice of choices) expect(probeCount(app, choice)).toBe(0);
  });

  test("reopening after a settled request offers all choices again", async () => {
    const app = await openUnit(open.id);
    await app.press(`id:${open.id}-cancel`);
    await app.waitFor(`id:${open.id}`, { state: "gone" });
    await app.press(`id:${open.id}-trigger`);
    await app.waitFor(`id:${open.id}-open`);
    await app.press(`id:${open.id}-open`);
    await app.waitFor(`id:${open.id}`, { state: "gone" });
    expect(probeCount(app, "cancel")).toBe(1);
    expect(probeCount(app, "open")).toBe(1);
    expect(probeCount(app, "trust")).toBe(0);
  });

  test("wraps a long URL and keeps every choice visible on a narrow window", async () => {
    const app = await openUnit(narrow.id, { width: narrow.width, height: narrow.height });
    const url = app.layout(`id:${narrow.id}-url`);
    expect(url?.width ?? 0).toBeLessThanOrEqual(narrow.width);
    expect(url?.height ?? 0).toBeGreaterThan(38);
    for (const choice of choices) expect(app.shows(`id:${narrow.id}-${choice}`)).toBe(true);
  });

  test("translates the controls and places the close button at the left in RTL", async () => {
    const app = await openUnit(rtl.id);
    await app.waitFor(`id:${rtl.id}-close`);
    const popup = app.layout(`id:${rtl.id}`);
    const close = app.layout(`id:${rtl.id}-close`);
    expect(close?.x).toBe((popup?.x ?? 0) + 10);
    expect(app.accessibility(`id:${rtl.id}-close`)?.name).toBe("إغلاق");
    expect(app.accessibility(`id:${rtl.id}-cancel`)?.name).toBe("إلغاء");
  });
});
