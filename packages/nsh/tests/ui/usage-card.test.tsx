import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { usageCardStates } from "../../src/ui/usage-card.states";
import reactDark from "../../units/usage-card/react.dark.layout.json";
import reactLight from "../../units/usage-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = usageCardStates.flatMap((state) => [state.id, `${state.id}-frame`, `${state.id}-title`, `${state.id}-value`, `${state.id}-bar`, `${state.id}-reset`]);

describe("UsageCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("usage-card", { colorScheme: scheme });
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
    const app = await openUnit("usage-card");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a balance-only window shows its value without a bar or a used caption", async () => {
    const app = await openUnit("usage-card");
    expect(app.texts()).toContain("¥635.27");
    expect(app.count("id:usage-balance-bar")).toBe(0);
    expect(app.texts()).toContain(t("settings.usage.card.resetsAt", { time: "Mon 09:00" }));
  });

  test("a window with a percentage keeps its bar and used caption", async () => {
    const app = await openUnit("usage-card");
    expect(app.count("id:usage-percent-bar")).toBe(1);
    expect(app.texts()).toContain(t("settings.usage.card.bar.used"));
  });

  test("the work-status toggle is labelled and toggles once", async () => {
    const app = await openUnit("usage-card");
    expect(app.count(`label:${t("settings.usage.page.options.showInWorkStatusAria")}`)).toBe(1);
    await app.press("id:usage-toggle-toggle");
    expect(probeCount(app, "usage-toggle-toggle")).toBe(1);
  });
});
