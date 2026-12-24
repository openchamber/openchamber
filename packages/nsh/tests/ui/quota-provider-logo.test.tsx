import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { quotaProviderLogoStates } from "../../src/ui/quota-provider-logo.states";
import reactDark from "../../units/quota-provider-logo/react.dark.layout.json";
import reactLight from "../../units/quota-provider-logo/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("QuotaProviderLogo", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("quota-provider-logo", { colorScheme: scheme });
      for (const { id, height } of quotaProviderLogoStates) {
        // NSH keeps no box for the empty logo, which React lists 0 px high.
        expect(app.count(`id:${id}`)).toBe(height > 0 ? 1 : 0);
        const reference = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect({ id, height: reference?.bounds.height }).toEqual({ id, height });
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: reference?.bounds.height, fill: reference?.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("quota-provider-logo");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
    expect(texts).toEqual([]);
  });

  test("provider images keep their names and extension marks are decorative", async () => {
    const app = await openUnit("quota-provider-logo");
    for (const { id, imageLabel } of quotaProviderLogoStates) {
      const image = `id:${id} >> role:image`;
      if (imageLabel === undefined) {
        expect(app.count(image)).toBe(0);
      } else {
        expect(app.count(image)).toBe(1);
        expect(app.accessibility(image)).toMatchObject({ role: "image", name: imageLabel });
      }
      expect(app.count(`id:${id} >> role:button`)).toBe(0);
    }
  });
});
