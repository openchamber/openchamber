import { describe, expect, test } from "nsh/test";

import { aboutUpdateBannersStates, downloadUrl } from "../../src/ui/about-update-banners.states";
import interactions from "../../units/about-update-banners/interactions.json";
import reactDark from "../../units/about-update-banners/react.dark.layout.json";
import reactLight from "../../units/about-update-banners/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";
import { expectReferenceBoxes, referenceState } from "../helpers/react-reference";

const baseAction = "about-update-banners-base-main-action";
const blockedActions = ["about-update-banners-blocked-main-action", "about-update-banners-blocked-remote-action"];
const keys = new Map([["Tab", "tab"], ["Enter", "return"], ["Space", "space"]]);

describe("AboutUpdateBanners", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("about-update-banners", { colorScheme: scheme });
      expect(app.count("id:about-update-banners-empty")).toBe(0);
      for (const { id, props } of aboutUpdateBannersStates) {
        expect(react.nodes.some((node: { testID: string | null }) => node.testID === id)).toBe(Boolean(props.main || props.remoteHost || props.appDownload));
      }
      expectReferenceBoxes(app, react);
    });

    test(`the update action uses React's hover fill, ${scheme}`, async () => {
      const app = await openUnit("about-update-banners", { colorScheme: scheme });
      await app.hover(`id:${baseAction}`);
      expectReactBox({ id: baseAction, hover: app.viewStyle(`id:${baseAction}`)?.backgroundColor }, {
        id: baseAction, hover: referenceState(react, baseAction, "hover"),
      });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("about-update-banners");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toContain("Le serveur ? est disponible");
    expect(texts).toContain("Le serveur 2.8.7 est disponible");
  });

  test("each available action has a translated button name and calls its own handler once", async () => {
    const app = await openUnit("about-update-banners");
    for (const { id, props } of aboutUpdateBannersStates) {
      const parts = [["main", props.main], ["remote", props.remoteHost], ["download", props.appDownload]] as const;
      for (const [part, offer] of parts) {
        const action = `${id}-${part}-action`;
        if (!offer) {
          expect(app.count(`id:${action}`)).toBe(0);
          continue;
        }
        const disabled = "info" in offer && offer.info?.installBlocked === "opencode-version";
        const label = "url" in offer ? "Télécharger" : "Mise à jour";
        expect(app.accessibility(`id:${action}`)).toMatchObject({ role: "button", name: label, disabled });
        if (disabled) {
          await expect(app.press(`id:${action}`)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
          expect(probeCount(app, action)).toBe(0);
        } else {
          await app.press(`id:${action}`);
          if (id === "about-update-banners-download-unsupported") {
            expect(probeCount(app, action)).toBe(0);
          } else {
            expect(probeCount(app, "url" in offer ? `${action}:${offer.url.trim()}` : action)).toBe(1);
          }
        }
      }
    }
  });

  for (const { id, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("about-update-banners");
      for (const step of steps) {
        if ("hover" in step) await app.hover(`id:${step.hover}`);
        if ("press" in step) {
          await app.press(`id:${step.press}`);
          const name = step.press.includes("-download-") ? `${step.press}:${downloadUrl}` : step.press;
          expect(probeCount(app, name)).toBe(1);
        }
        if ("key" in step) {
          const key = keys.get(step.key);
          if (!key) throw new Error(`Unsupported test key: ${step.key}`);
          await app.keyboard.press(key);
          expect(probeCount(app, baseAction)).toBe(key === "tab" ? 0 : 1);
          for (const action of blockedActions) expect(probeCount(app, action)).toBe(0);
        }
      }
    });
  }

  test("without an injected opener, the download opens through the native shell", async () => {
    const app = await openUnit("about-update-banners", {}, { nativeDownload: "true" });
    await app.press("id:about-update-banners-download-only-download-action");
    expect(app.openedUrls()).toEqual([downloadUrl]);
  });
});
