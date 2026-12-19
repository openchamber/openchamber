import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { cssMaskUrl, GUEST_RAIL_ICON_MASK_SIZE } from "@/components/layout/guestRailIconMask";

import { guestRailIconStates } from "../../src/ui/guest-rail-icon.states";
import reactDark from "../../units/guest-rail-icon/react.dark.layout.json";
import reactLight from "../../units/guest-rail-icon/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("guest rail icons", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("guest-rail-icon", { colorScheme: scheme });
      for (const { id, masked } of guestRailIconStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React layout for ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expect(app.count(`id:${id}-artwork`)).toBe(masked ? 1 : 0);
        if (masked) expect(expected.background).toBe(expected.color);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: masked ? null : expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("guest-rail-icon");
    const label = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "guest-rail-icon-rtl-label");
    if (!label?.text) throw new Error("Missing React RTL label");
    expect(app.texts()).toContain(label.text);
  });

  test("icons stay decorative and the RTL row leaves the icon at the start", async () => {
    const app = await openUnit("guest-rail-icon");
    expect(app.count("role:image")).toBe(0);
    expect(app.count("role:button")).toBe(0);
    const icon = app.layout("id:guest-rail-icon-rtl");
    const label = app.layout("id:guest-rail-icon-rtl-label");
    expect(icon).not.toBeNull();
    expect(label).not.toBeNull();
    if (icon && label) expect(icon.x).toBeGreaterThan(label.x);
  });

  test("quotes asset URLs including query strings, quotes and backslashes", () => {
    const url = "https://fixture.invalid/api/guests/rail-fixture/icon.svg?oc_url_token=fixture";
    expect(cssMaskUrl(url)).toBe(`url("${url}")`);
    expect(cssMaskUrl('x"y\\z')).toBe('url("x\\"y\\\\z")');
  });

  test("fits guest marks inside the built-in glyph inset", async () => {
    expect(GUEST_RAIL_ICON_MASK_SIZE).toBe("84%");
    const app = await openUnit("guest-rail-icon");
    const icon = app.layout("id:guest-rail-icon-package-ready");
    const artwork = app.layout("id:guest-rail-icon-package-ready-artwork");
    if (!icon || !artwork) throw new Error("Missing native package artwork");
    expect(Math.abs(artwork.width - icon.width * 0.84)).toBeLessThan(1);
  });
});
