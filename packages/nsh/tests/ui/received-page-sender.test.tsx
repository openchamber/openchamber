import { describe, expect, test } from "nsh/test";

import { receivedPageSenderStates } from "../../src/ui/received-page-sender.states";
import reactDark from "../../units/received-page-sender/react.dark.layout.json";
import reactLight from "../../units/received-page-sender/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";
import { expectReactBox } from "../helpers/react-box";

const unit = "received-page-sender";
const identityParts = ["frame", "identity", "label", "badge"];
const warningParts = ["warning", "icon", "message"];

describe("ReceivedPageSender", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`matches React's layout, fills and text in ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, props } of receivedPageSenderStates) {
        const warns = props.sender.contact === "keys-changed";
        const required = [id, ...identityParts.map((part) => `${id}-${part}`)];
        if (warns) required.push(...warningParts.map((part) => `${id}-${part}`));
        for (const testID of required) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          const selector = `id:${testID}`;
          const actual = app.layout(selector);
          if (!expected || !actual) throw new Error(`Missing ${testID} in ${expected ? "NSH" : "React"}`);
          expectReactBox({ id: testID, height: actual.height, fill: app.viewStyle(selector)?.backgroundColor ?? null }, {
            id: testID, height: expected.bounds.height, fill: expected.background,
          });
          if (expected.text) {
            expect(app.accessibility(selector)?.name?.trimEnd()).toBe(expected.text.trimEnd());
            expect(app.spanStyle(selector).color).toBe(expected.color);
          }
        }
        if (!warns) {
          for (const part of warningParts) {
            const testID = `${id}-${part}`;
            expect(react.nodes.some((node: { testID: string | null }) => node.testID === testID)).toBe(false);
            expect(app.count(`id:${testID}`)).toBe(0);
          }
        }
      }
    });
  }

  test("keeps the badge on one line and mirrors the warning and identity rows", async () => {
    const app = await openUnit(unit);
    const bounds = (id: string, part: string) => {
      const layout = app.layout(`id:${unit}-${id}-${part}`);
      if (!layout) throw new Error(`Missing ${id}-${part}`);
      return layout;
    };

    expect(bounds("narrow", "label").height).toBe(bounds("confirmed", "label").height);
    expect(bounds("narrow", "message").height).toBeGreaterThan(bounds("keys-changed", "message").height);
    expect(bounds("keys-changed", "badge").x).toBeGreaterThan(bounds("keys-changed", "label").x);
    expect(bounds("rtl", "label").x).toBeGreaterThan(bounds("rtl", "badge").x);
    expect(bounds("keys-changed", "message").x).toBeGreaterThan(bounds("keys-changed", "icon").x);
    expect(bounds("rtl", "icon").x).toBeGreaterThan(bounds("rtl", "message").x);
    expect(app.count("role:button")).toBe(0);
    expect(app.count("role:alert")).toBe(0);
  });
});
