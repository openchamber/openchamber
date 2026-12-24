import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { resolveMobileProjectIconTint } from "../../src/ui/mobile-project-icon";
import { mobileProjectIconStates } from "../../src/ui/mobile-project-icon.states";
import reactDark from "../../units/mobile-project-icon/react.dark.layout.json";
import reactLight from "../../units/mobile-project-icon/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

/** The engine names an inline image by a digest of its bytes. */
const inlineImageKey = (url: string) =>
  `data:image/png;nsh-key=${crypto.createHash("sha256").update(Uint8Array.fromBase64(url.split(",")[1])).digest("hex").slice(0, 32)}`;

describe("MobileProjectIcon", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("mobile-project-icon", { colorScheme: scheme });
      await app.waitFor("id:mobile-project-icon-rtl-label");
      // The test host decodes no images, so it has to be told which one cannot be read.
      for (const { props, imageResponse } of mobileProjectIconStates) {
        if (imageResponse === "invalid" && props.iconImageUrl) await app.failImages(inlineImageKey(props.iconImageUrl));
      }
      for (const { id, props, imageResponse } of mobileProjectIconStates) {
        const art = imageResponse === "ready" ? "image" : "glyph";
        const parts = [id, `${id}-${art}`];
        if (props.size !== "xs" && props.project.iconImage) parts.push(`${id}-tile`);
        for (const part of parts) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === part);
          if (!expected) throw new Error(`Missing React layout for ${part}`);
          await app.waitFor(`id:${part}`);
          expect(app.count(`id:${part}`)).toBe(1);
          expectReactBox({ id: expected?.testID, part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: expected?.testID, part, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-project-icon");
    await app.waitFor("id:mobile-project-icon-rtl-label");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("an xs symbol stands alone while an xs project image keeps its color tile", async () => {
    const app = await openUnit("mobile-project-icon");
    expect(app.count("id:mobile-project-icon-symbol-xs-glyph")).toBe(1);
    expect(app.viewStyle("id:mobile-project-icon-symbol-xs")?.backgroundColor ?? null).toBeNull();
    expect(resolveMobileProjectIconTint("#f76b15", undefined)).toBe("#f76b15");
    expect(app.count("id:mobile-project-icon-image-xs-image")).toBe(1);
    expect(app.viewStyle("id:mobile-project-icon-image-xs")?.backgroundColor).toBe("#f76b15ff");
  });

  test("the resolved palette color takes precedence, and unavailable sources keep a glyph on the configured tile", async () => {
    expect(resolveMobileProjectIconTint("#f76b15", "#d6409f")).toBe("#d6409f");
    expect(resolveMobileProjectIconTint("unknown", undefined)).toBeNull();
    const app = await openUnit("mobile-project-icon");
    // The test host decodes no images, so it has to be told that the broken one cannot be read.
    await app.failImages("data:image/png;*");
    for (const state of ["loading-xs", "failed-xs", "invalid-xs", "unversioned-image-xs"]) {
      const id = `id:mobile-project-icon-${state}`;
      await app.waitFor(`${id}-glyph`);
      expect(app.count(`${id}-glyph`)).toBe(1);
      expect(app.count(`${id}-image`)).toBe(0);
      expect(app.viewStyle(id)?.backgroundColor).toBe("#f76b15ff");
    }
  });

  test("an image decode failure swaps in the glyph and leaves the tile in place", async () => {
    const app = await openUnit("mobile-project-icon");
    await app.failImages("data:image/png;*");
    for (const size of ["xs", "md"] as const) {
      const id = `id:mobile-project-icon-image-${size}`;
      expect(app.count(`${id}-image`)).toBe(0);
      expect(app.layout(`${id}-glyph`)?.height).toBe(size === "xs" ? 14 : 20);
      const tile = size === "xs" ? id : `${id}-tile`;
      expect(app.viewStyle(tile)?.backgroundColor).toBe("#f76b15ff");
    }
  });

  test("project icons are decorative in both image and glyph states", async () => {
    const app = await openUnit("mobile-project-icon");
    for (const { id, imageResponse } of mobileProjectIconStates) {
      expect(app.accessibility(`id:${id}`)).toBeNull();
      expect(app.accessibility(`id:${id}-${imageResponse === "ready" ? "image" : "glyph"}`)).toBeNull();
    }
  });
});
