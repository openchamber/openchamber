import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { offlineDocument } from "../../src/ui/mobile-offline-pages.states";
import dark from "../../units/mobile-offline-pages/react.dark.layout.json";
import light from "../../units/mobile-offline-pages/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "mobile-offline-pages";
const target = (part: string) => `id:${unit}-${part}`;
const openCase = (part: string) => openUnit(unit, { width: 390, height: 640 }, { case: `${unit}-${part}` });
type ReferenceRow = { testID?: string; bounds: { height: number }; background?: string | null; text?: string | null };

describe("Offline mobile pages", () => {
  for (const [colorScheme, reference] of [["light", light], ["dark", dark]] as const) {
    test(`the offline list matches React in ${colorScheme}`, async () => {
      const app = await openUnit(unit, { colorScheme, width: 390, height: 640 });
      await app.waitFor(target("list-list"));
      for (const part of ["list-pages", "list-list"]) {
        const expected: ReferenceRow | undefined = reference.nodes.find((row: ReferenceRow) => row.testID === `${unit}-${part}`);
        expect(expected).toBeDefined();
        expectReactBox({ id: expected?.testID, height: app.layout(target(part))?.height }, { id: expected?.testID, height: expected?.bounds.height });
        expectReactBox({ id: `${unit}-${part}`, fill: app.viewStyle(target(part))?.backgroundColor ?? null }, {
          id: `${unit}-${part}`, fill: expected?.background,
        });
      }
      expect(reference.nodes.some((row: ReferenceRow) => row.text === offlineDocument.title)).toBe(true);
      expect(app.texts()).toContain(offlineDocument.title);
    });
  }

  test("the same offline link can reopen the list after it is dismissed", async () => {
    const app = await openCase("closed");
    expect(app.count(target("closed-pages"))).toBe(0);
    await app.press(target("closed-link"));
    await app.waitFor(target("closed-list"));
    expect(app.accessibility(target("closed-pages"))?.role).toBe("dialog");
    expect(app.accessibility(target("closed-pages"))?.name).toBe(t("contextPanel.mode.pages"));
    expect(app.accessibility(target("closed-list"))?.role).toBe("list");
    const close = target("closed-pages-close");
    expect(app.accessibility(close)?.role).toBe("button");
    expect(app.accessibility(close)?.name).toBe(t("mobile.surface.closeAria"));
    expect(app.accessibility(close)?.disabled).toBe(false);
    await app.keyboard.press("escape");
    expect(app.count(target("closed-list"))).toBe(0);
    await app.press(target("closed-link"));
    await app.waitFor(target("closed-list"));
  });

  test("pending delivery can reveal the list while an empty cache leaves welcome visible", async () => {
    const empty = await openCase("empty");
    expect(empty.count(target("empty"))).toBe(1);
    expect(empty.count(target("empty-pages"))).toBe(0);
    const pending = await openCase("pending");
    expect(pending.count(target("pending-pages"))).toBe(0);
    await pending.press(target("pending-load"));
    await pending.waitFor(target("pending-list"));
  });

  test("the named document opens read-only and its close returns to the offline list", async () => {
    const app = await openCase("list");
    const row = target(`list-row-${offlineDocument.receivedId}`);
    await app.waitFor(row);
    expect(app.accessibility(row)?.role).toBe("button");
    expect(app.accessibility(row)?.name).toContain(offlineDocument.title);
    await app.press(row);
    await app.waitFor(target("list-detail"));
    expect(app.accessibility(target("list-detail"))?.name).toBe(offlineDocument.title);
    expect(app.count(target("list-document-add"))).toBe(0);
    await app.press(target("list-detail-close"));
    expect(app.count(target("list-detail"))).toBe(0);
    expect(app.count(target("list-list"))).toBe(1);
  });
});
