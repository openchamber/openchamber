import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import reactDark from "../../units/guest-integrations-section/react.dark.layout.json";
import reactLight from "../../units/guest-integrations-section/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const ids = ["ltr", "rtl"].flatMap((direction) => [`guests-${direction}`, `guests-${direction}-frame`]);

describe("GuestIntegrationsSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the section is drawn where React draws it, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("guest-integrations-section", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("guest-integrations-section");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("lists active non-bundled integrations with their connection status", async () => {
    const app = await openUnit("guest-integrations-section");
    expect(app.count("id:guests-ltr-acme-docs")).toBe(1);
    expect(app.count("id:guests-ltr-issue-desk")).toBe(1);
    expect(app.count("id:guests-ltr-bundled-helper")).toBe(0);
    const texts = app.texts();
    expect(texts).toContain("dev@acme.test");
    expect(texts).toContain(t("settings.integrations.guests.status.notConnected"));
  });
});
