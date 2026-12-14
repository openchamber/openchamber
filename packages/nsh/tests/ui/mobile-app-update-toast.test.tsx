import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import {
  mobileAppUpdateToastStates,
  mobileUpdateDismissedKey,
  mobileUpdateDownloadUrl,
  mobileUpdateID,
} from "../../src/ui/mobile-app-update-toast.states";
import interactions from "../../units/mobile-app-update-toast/interactions.json";
import reactDark from "../../units/mobile-app-update-toast/react.dark.layout.json";
import reactLight from "../../units/mobile-app-update-toast/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

const select = (id: string) => `id:${mobileUpdateID(id)}`;
const download = `download:${mobileUpdateDownloadUrl}`;
const empty = select("empty");
const openToast = (state = "base") => openUnit("mobile-app-update-toast", { clock: {} }, { state });

async function play(app: App, interaction: typeof interactions[number]) {
  await app.waitFor(`id:${interaction.from}`);
  for (const step of interaction.steps) {
    if ("press" in step && step.press) await app.press(`id:${step.press}`);
    if ("hover" in step) await app.hover(`id:${step.hover}`);
    if ("focus" in step && step.focus) {
      await app.keyboard.press("tab");
      if (step.focus.endsWith("-close")) await app.keyboard.press("tab");
    }
    if ("key" in step && step.key) await app.keyboard.press(step.key === "Enter" ? "return" : "space");
    if ("waitFor" in step && step.waitFor) await app.waitFor(`id:${step.waitFor}`);
  }
}

describe("MobileAppUpdateToast", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`draws the same banner and controls as React in ${scheme}`, async () => {
      const app = await openUnit("mobile-app-update-toast", { colorScheme: scheme, clock: {} });
      await app.waitFor(select("base"));
      await app.clock?.runFor(500);
      const parts = ["base", "base-icon", "base-title", "base-description", "base-action", "base-close"];
      const nodes = parts.map((part) => react.nodes.find((node: { testID: string }) => node.testID === mobileUpdateID(part)));
      expect(nodes.filter(Boolean)).toHaveLength(parts.length);
      expectReferenceBoxes(app, { nodes: nodes.filter((node) => node !== undefined) });
      expect(app.texts()).toContain("OpenChamber update available");
      expect(app.texts()).toContain("Version 2.10.0 is ready for Android.");
      expect(app.texts()).toContain("Download");
      expect(app.accessibility(select("base-action"))).toMatchObject({ role: "button", name: "Download", disabled: false });
      expect(app.accessibility(select("base-close"))).toMatchObject({ role: "button", name: "Close", disabled: false });
      expect(app.accessibility(select("base"))?.role).toBe("alert");
    });
  }

  for (const { id, shown } of mobileAppUpdateToastStates) {
    test(`opens directly in the ${id} state`, async () => {
      const app = await openToast(id);
      await app.waitFor(select(`state-${id}`));
      if (shown) await app.waitFor(select(id));
      else {
        await app.clock?.runFor(500);
        expect(app.count(select(id))).toBe(0);
        expect(app.count(empty)).toBe(1);
        expect(probeCount(app, download)).toBe(0);
      }
    });
  }

  for (const interaction of interactions) {
    test(interaction.id, async () => {
      const app = await openToast();
      await play(app, interaction);
      const downloaded = /-download(-key)?$/.test(interaction.id);
      expect(probeCount(app, download)).toBe(downloaded ? 1 : 0);
      if (downloaded || interaction.id.endsWith("-remove-unavailable") || interaction.id.endsWith("-remove-no-version")) {
        expect(app.storage()[mobileUpdateDismissedKey]).toBeUndefined();
      }
      if (/-close(-key)?$/.test(interaction.id)) {
        await app.waitUntil(() => app.storage()[mobileUpdateDismissedKey] === "2.10.0");
      }
      if (interaction.id.endsWith("-skip-dismissed")) {
        expect(app.count(select("dismissed"))).toBe(0);
      }
      if (interaction.id.endsWith("-show-narrow")) {
        expect(app.layout(select("narrow"))?.width).toBe(288);
        expect(app.texts()).toContain("Version 2.10.1-android.2026.12.10 is ready for Android.");
      }
      if (interaction.id.endsWith("-show-rtl")) {
        expect(app.accessibility(select("rtl-action"))?.name).toBe("تنزيل");
        const x = (part: string) => app.layout(select(`rtl-${part}`))?.x ?? Number.NaN;
        expect(x("action")).toBeGreaterThan(x("close"));
      }
      if (/-(hover|focus)$/.test(interaction.id)) expect(app.count(select("base"))).toBe(1);
    });
  }

  test("does not time out or show the same version again after the download action", async () => {
    const app = await openToast();
    await app.waitFor(select("base"));
    await app.clock?.runFor(60_000);
    expect(app.count(select("base"))).toBe(1);
    await app.press(select("base-action"));
    await app.waitFor(empty);
    await app.press(select("select-unavailable"));
    await app.press(select("select-base"));
    await app.clock?.runFor(500);
    expect(app.count(select("base"))).toBe(0);
    expect(probeCount(app, download)).toBe(1);
    expect(app.storage()[mobileUpdateDismissedKey]).toBeUndefined();
  });

  test("a closed version stays hidden after remount, but a newer version shows", async () => {
    const app = await openToast();
    await app.waitFor(select("base"));
    await app.press(select("base-close"));
    await app.waitUntil(() => app.storage()[mobileUpdateDismissedKey] === "2.10.0");

    const reopened = await openUnit("mobile-app-update-toast", { clock: {}, storage: app.storage() });
    await reopened.waitFor(select("state-base"));
    await reopened.clock?.runFor(500);
    expect(reopened.count(select("base"))).toBe(0);
    await reopened.press(select("select-narrow"));
    await reopened.waitFor(select("narrow"));
    expect(reopened.storage()[mobileUpdateDismissedKey]).toBe("2.10.0");
  });

  test("a newer banner arriving during the close animation preserves the skipped version", async () => {
    const app = await openToast();
    await app.waitFor(select("base"));
    await app.press(select("base-close"));
    await app.press(select("select-narrow"));
    await app.waitFor(select("narrow"));
    await app.waitUntil(() => app.storage()[mobileUpdateDismissedKey] === "2.10.0");
  });

  test("swiping the banner away skips its version without opening the link", async () => {
    const app = await openToast();
    await app.waitFor(select("base"));
    await app.drag(select("base-icon"), { x: 90, y: 0 });
    await app.waitFor(empty);
    await app.waitUntil(() => app.storage()[mobileUpdateDismissedKey] === "2.10.0");
    expect(probeCount(app, download)).toBe(0);
  });
});
