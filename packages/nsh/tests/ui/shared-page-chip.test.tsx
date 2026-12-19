import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t, template } from "../../src/lib/i18n";
import { sharedPageChipStates } from "../../src/ui/shared-page-chip.states";
import reactDark from "../../units/shared-page-chip/react.dark.layout.json";
import reactLight from "../../units/shared-page-chip/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const part = (state: string, name: string) => `id:shared-page-chip-${state}-${name}`;

describe("SharedPageChip", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the states React can draw have its heights and fills, ${scheme}`, async () => {
      const app = await openUnit("shared-page-chip", { colorScheme: scheme });
      for (const { id } of sharedPageChipStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("shared-page-chip");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("before the page opens the chip names the host; a failed registration says so", async () => {
    const app = await openUnit("shared-page-chip");
    expect(app.texts()).toContain(t("chat.sharedPage.chip.label", { host: "pages.example.com" }));
    expect(app.shows(part("failed", "failed"))).toBe(true);
    expect(app.shows(part("loading", "loading"))).toBe(true);
    expect(app.shows(part("turned-off", "turned-off"))).toBe(true);
  });

  test("an opened page shows its title, status and at most three outline lines, and syncs the reference once", async () => {
    const app = await openUnit("shared-page-chip");
    expect(app.texts()).toContain("Pick the release date");
    expect(app.texts()).toContain(template("chat.sharedPage.status.waiting"));
    expect(app.texts()).toContain("Add a note");
    expect(app.texts()).not.toContain("Hidden fourth");
    expect(probeCount(app, "shared-page-chip-waiting:change:Pick the release date")).toBe(1);
    expect(app.texts()).toContain(template("chat.sharedPage.status.readOnly"));
  });

  test("a locked page says it is locked", async () => {
    const app = await openUnit("shared-page-chip");
    expect(app.texts()).toContain(template("chat.sharedPage.status.locked"));
  });

  test("a relay error offers a retry that runs once", async () => {
    const app = await openUnit("shared-page-chip");
    expect(app.texts()).toContain(template("chat.sharedPage.chip.relayError"));
    await app.press(part("relay-error", "retry"));
    expect(probeCount(app, "shared-page-chip-relay-error:retry")).toBe(1);
  });
});
