import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { accountKeysDialogStates, accountKeysFixtureAccountId } from "../../src/ui/account-keys-dialog.states";
import interactions from "../../units/account-keys-dialog/interactions.json";
import reactDark from "../../units/account-keys-dialog/react.dark.layout.json";
import reactLight from "../../units/account-keys-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectHeightsAndFills } from "../helpers/reference-a";

const base = "account-keys-dialog";
const setupTitle = "Set up sync for your account to connect";
const enrolmentTitle = "Add this device to your account to connect";
const close = "label:Close";
const arabicClose = "label:إغلاق";

function openState(id: string) {
  const state = accountKeysDialogStates.find((entry) => entry.id === id);
  if (!state) throw new Error(`Unknown fixture state: ${id}`);
  return openUnit(id, { width: state.width, height: state.height });
}

function expectCancellation(app: App, need: "setup" | "enrolment") {
  expect(probeCount(app, "cancel")).toBe(1);
  expect(probeCount(app, `finish:${accountKeysFixtureAccountId}:${need}:false`)).toBe(1);
  expect(probeCount(app, `finish:${accountKeysFixtureAccountId}:${need}:true`)).toBe(0);
}

describe("AccountKeysDialog", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the open dialog has React's height, fill and title in ${scheme}`, async () => {
      const app = await openUnit(base, { colorScheme: scheme });
      const parts = [base, `${base}-backdrop`, `${base}-header`, `${base}-title`];
      for (const id of parts) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(true);
        expect(app.count(`id:${id}`)).toBe(1);
      }
      expectHeightsAndFills(app, react, parts);
      const title = react.nodes.find((node: { testID: string | null; text: string | null }) => node.testID === `${base}-title`);
      expect(title?.text).toBe(setupTitle);
      expect(app.texts()).toContain(setupTitle);
    });
  }

  test("each prompt names the dialog and leaves the close button enabled", async () => {
    const titles = [setupTitle, enrolmentTitle, null, enrolmentTitle, "اضبط مزامنة حسابك للاتصال"];
    for (const [index, { id, need }] of accountKeysDialogStates.entries()) {
      const app = await openState(id);
      if (!need) {
        expect(app.count(`id:${id}`)).toBe(0);
        expect(probeCount(app, "cancel")).toBe(0);
        continue;
      }
      await app.waitFor(`id:${id}-title`);
      expect(app.accessibility("role:dialog")?.name).toBe(titles[index]);
      expect(app.accessibility(`id:${id}-title`)?.role).toBe("header");
      const button = id === `${base}-rtl` ? arabicClose : close;
      expect(app.accessibility(button)?.role).toBe("button");
      expect(app.enabled(button)).toBe(true);
    }
  });

  test("the narrow frame wraps the long title without losing the close button", async () => {
    const id = `${base}-narrow`;
    const app = await openState(id);
    expect(app.layout(`id:${id}`)?.width).toBe(224);
    expect(app.layout(`id:${id}-title`)?.height ?? 0).toBeGreaterThan(14);
    expect(app.layout(close)?.width).toBe(28);
  });

  test("the Arabic dialog puts the close button at its left end", async () => {
    const id = `${base}-rtl`;
    const app = await openState(id);
    await app.waitFor(`id:${id}-title`);
    const popup = app.layout(`id:${id}`);
    const button = app.layout(arabicClose);
    expect((button?.x ?? 0) - (popup?.x ?? 0)).toBe(10);
  });

  test("pressing Close after hover cancels enrolment once", async () => {
    const id = `${base}-enrolment`;
    const app = await openState(id);
    await app.hover(close);
    expect(probeCount(app, "cancel")).toBe(0);
    await app.press(close);
    await app.waitFor(`id:${id}`, { state: "gone" });
    expectCancellation(app, "enrolment");
  });

  test("a backdrop press cancels setup once", async () => {
    const app = await openState(base);
    await app.press(`id:${base}-backdrop`, { position: { x: 8, y: 8 } });
    await app.waitFor(`id:${base}`, { state: "gone" });
    expectCancellation(app, "setup");
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openState(from);
      for (const step of steps) {
        if ("press" in step && step.press) await app.press(`id:${step.press}`);
        else if (step.waitFor) await app.waitFor(`id:${step.waitFor}`);
        else if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
      }
      switch (id) {
        case "account-keys-dialog-opened":
          expect(app.accessibility("role:dialog")?.name).toBe(enrolmentTitle);
          expect(probeCount(app, "open:enrolment")).toBe(1);
          expect(probeCount(app, "cancel")).toBe(0);
          break;
        case "account-keys-dialog-keyboard-reopened":
          expect(app.accessibility("role:dialog")?.name).toBe(enrolmentTitle);
          expect(probeCount(app, "open:enrolment")).toBe(2);
          expectCancellation(app, "enrolment");
          break;
        default:
          await app.waitFor(`id:${from}`, { state: "gone" });
          expectCancellation(app, id === "account-keys-dialog-escaped" ? "setup" : "enrolment");
      }
    });
  }
});
