import { describe, expect, test } from "nsh/test";

import { mobileRunProviderCustomIcons, mobileRunProviderLogosStates } from "../../src/ui/mobile-run-provider-logos.states";
import reactDark from "../../units/mobile-run-provider-logos/react.dark.layout.json";
import reactLight from "../../units/mobile-run-provider-logos/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReferenceBoxes } from "../helpers/react-reference";

describe("MobileRunProviderLogos", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's heights, fills and opacity in ${scheme}`, async () => {
      const app = await openUnit("mobile-run-provider-logos", { colorScheme: scheme });
      for (const { id, props } of mobileRunProviderLogosStates) {
        const children = props.providerIDs.slice(0, 4).map((_, index) => `${id}-cell-${index}`);
        for (const nodeID of [`${id}-frame`, id, ...children]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === nodeID);
          expect(expected?.testID).toBe(nodeID);
          // Without logos the row takes no height in React, and the test host lists no view of that size.
          expect(app.count(`id:${nodeID}`)).toBe(expected?.bounds.height === 0 ? 0 : 1);
        }
      }
      expectReferenceBoxes(app, react);
    });
  }

  test("keeps the first four provider slots in order and mirrors their overlap in RTL", async () => {
    const app = await openUnit("mobile-run-provider-logos");
    for (const { id, direction, props } of mobileRunProviderLogosStates) {
      const providers = props.providerIDs.slice(0, 4);
      const step = direction === "rtl" ? -12 : 12;
      const firstX = app.layout(`id:${id}-cell-0`)?.x ?? 0;
      for (const [index, providerID] of providers.entries()) {
        const cell = `id:${id}-cell-${index}`;
        expect(app.layout(cell)?.x).toBe(firstX + index * step);
        const logo = `${cell}-logo`;
        if (providerID === "") {
          expect(app.count(logo)).toBe(0);
        } else if (providerID === "cohere") {
          expect(app.count(logo)).toBe(1);
          expect(app.accessibility(logo)).toBeNull();
        } else if (providerID !== "mistral" && Object.hasOwn(mobileRunProviderCustomIcons, providerID)) {
          expect(app.count(logo)).toBe(1);
          expect(app.accessibility(logo)?.name).not.toBe(`${providerID} logo`);
        } else {
          expect(app.accessibility(logo)?.role).toBe("image");
          expect(app.accessibility(logo)?.name).toBe(`${providerID} logo`);
        }
      }
      expect(app.count(`id:${id}-cell-${providers.length}`)).toBe(0);
    }
  });

  test("shows React's texts", async () => {
    const app = await openUnit("mobile-run-provider-logos");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });
});
