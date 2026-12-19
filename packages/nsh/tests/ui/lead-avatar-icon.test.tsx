import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { leadAvatarIconStates } from "../../src/ui/lead-avatar-icon.states";
import reactDark from "../../units/lead-avatar-icon/react.dark.layout.json";
import reactLight from "../../units/lead-avatar-icon/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

describe("LeadAvatarIcon", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every face and frame has React's height and fill in ${scheme}`, async () => {
      const app = await openUnit("lead-avatar-icon", { colorScheme: scheme });
      for (const { id } of leadAvatarIconStates) {
        for (const testID of [id, `${id}-frame`]) {
          const expected = react.nodes.find((node: { testID: string | null }) => node.testID === testID);
          expect({ testID, inReference: Boolean(expected), mounted: app.count(`id:${testID}`) }).toEqual({
            testID, inReference: true, mounted: 1,
          });
          expectReactBox({
            testID, height: app.layout(`id:${testID}`)?.height, fill: app.viewStyle(`id:${testID}`)?.backgroundColor ?? null,
          }, { testID, height: expected?.bounds.height, fill: expected?.background });
        }
      }
    });
  }

  test("draws no visible text, even when an image has a long name", async () => {
    const app = await openUnit("lead-avatar-icon");
    expect(app.texts()).toEqual(reactLight.nodes.flatMap((node: { text?: string }) => node.text ? [node.text] : []));
    expect(app.texts()).toEqual([]);
  });

  test("only exposes the two named images and keeps their complete translated names", async () => {
    const app = await openUnit("lead-avatar-icon");
    const narrow = "id:lead-avatar-icon-narrow";
    const rtl = "id:lead-avatar-icon-rtl";
    const longName = "اختر الوجه الذي يظهر به هذا القائد في الشريط الجانبي وعلامات التبويب: روبوت ولون.";
    await app.waitUntil(() => app.accessibility(rtl)?.name === longName);
    expect(app.accessibility(narrow)).toMatchObject({ role: "image", name: "قائد" });
    expect(app.accessibility(rtl)).toMatchObject({ role: "image", name: longName });
    for (const { id, labelKey } of leadAvatarIconStates) {
      if (!labelKey) expect(app.accessibility(`id:${id}`)).toBeNull();
    }
  });

  test("keeps the glyph on the leading edge of narrow and RTL rows", async () => {
    const app = await openUnit("lead-avatar-icon");
    const narrow = app.layout("id:lead-avatar-icon-narrow");
    const narrowFrame = app.layout("id:lead-avatar-icon-narrow-frame");
    expect(narrow).toMatchObject({ x: narrowFrame?.x, width: 14, height: 14 });
    const rtl = app.layout("id:lead-avatar-icon-rtl");
    const rtlFrame = app.layout("id:lead-avatar-icon-rtl-frame");
    expect(rtl).toMatchObject({ x: (rtlFrame?.x ?? 0) + 108, width: 12, height: 12 });
  });
});
