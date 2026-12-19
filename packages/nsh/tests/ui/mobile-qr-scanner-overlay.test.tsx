import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { mobileQrScannerOverlayStates } from "../../src/ui/mobile-qr-scanner-overlay.states";
import interactions from "../../units/mobile-qr-scanner-overlay/interactions.json";
import reactDark from "../../units/mobile-qr-scanner-overlay/react.dark.layout.json";
import reactLight from "../../units/mobile-qr-scanner-overlay/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";
import { expectHoverFill } from "../helpers/reference-a";

const unit = "mobile-qr-scanner-overlay";
const base = `${unit}-base`;
const cancel = `${base}-cancel`;
const native = `${unit}-native`;
const loading = `${unit}-loading`;

async function openScanner(scheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme: scheme });
  await app.waitFor(`id:${base}`);
  return app;
}

describe("MobileQrScannerOverlay", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openScanner(scheme);
      for (const { id, mode } of mobileQrScannerOverlayStates) {
        const parts = mode === "scanner" ? [id, `${id}-frame`, `${id}-cancel`] : [id, `${id}-frame`];
        for (const part of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openScanner();
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("names the dialog, its cancel button, and the connecting announcement", async () => {
    const app = await openScanner();
    expect(app.accessibility(`id:${base}`)?.role).toBe("dialog");
    expect(app.accessibility(`id:${base}`)?.name).toBe("مسح رمز QR");
    expect(app.accessibility(`id:${cancel}`)?.role).toBe("button");
    expect(app.accessibility(`id:${cancel}`)?.name).toBe("إلغاء");
    expect(app.accessibility(`id:${loading}`)?.name).toBe("جارٍ الاتصال…");
    expect(app.accessibility("role:image[شعار OpenChamber]")?.role).toBe("image");
  });

  test("the scanner-managed screen and loading screen have no cancel control", async () => {
    const app = await openScanner();
    for (const id of [native, loading]) {
      expect(app.count(`id:${id}-cancel`)).toBe(0);
      expect(probeCount(app, `${id}:onCancel`)).toBe(0);
    }
  });

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openScanner();
      let dismissed = false;
      for (const step of interaction.steps) {
        if ("press" in step && step.press !== undefined) await app.press(`id:${step.press}`);
        if ("hover" in step) await expectHoverFill(app, reactLight, step.hover);
        if ("key" in step && step.key !== undefined) {
          await app.keyboard.press(step.key === "Enter" ? "return" : step.key.toLowerCase());
        }
        if ("waitFor" in step && step.waitFor !== undefined) {
          await app.waitFor(`id:${step.waitFor}`);
          dismissed = true;
        }
      }
      expect(probeCount(app, `${interaction.from}:onCancel`)).toBe(dismissed ? 1 : 0);
      expect(app.count(`id:${interaction.from}`)).toBe(dismissed ? 0 : 1);
    });
  }

  test("backgrounding cancels both scanner modes once and leaves connection loading alone", async () => {
    const app = await openScanner();
    if (!headless(app)) return;
    await app.setLifecycle("inactive");
    expect(probeCount(app, `${base}:onCancel`)).toBe(0);
    await app.setLifecycle("background");
    await app.waitFor(`id:${base}-dismissed`);
    await app.waitFor(`id:${native}-dismissed`);
    await app.setLifecycle("active");
    await app.setLifecycle("background");
    for (const { id, mode } of mobileQrScannerOverlayStates) {
      expect(probeCount(app, `${id}:onCancel`)).toBe(mode === "loading" ? 0 : 1);
    }
    expect(app.shows(`id:${loading}`)).toBe(true);
  });
});
