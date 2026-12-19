import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { changeRequestDiffUnavailableStates } from "../../src/ui/change-request-diff-unavailable.states";
import reactDark from "../../units/change-request-diff-unavailable/react.dark.layout.json";
import reactLight from "../../units/change-request-diff-unavailable/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const unit = "change-request-diff-unavailable";
const text = (state: string) => `id:${unit}-${state}-text`;

describe("ChangeRequestDiffUnavailable", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      await app.waitUntil(() => app.count("id:fixture") === 1);
      for (const { id } of changeRequestDiffUnavailableStates) {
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
    const app = await openUnit(unit);
    await app.waitUntil(() => app.count("id:fixture") === 1);
    const texts = app.texts();
    for (const node of reactLight.nodes) {
      if (node.text) expect(texts).toContain(node.text.trim());
    }
  });

  test("explains the host's missing diff capability without offering a retry", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    expect(app.accessibility(text("base"))?.name).toContain("GitHub doesn't serve pull request diffs");
    expect(app.accessibility(text("merge"))?.name).toContain("GitLab doesn't serve merge request diffs");
    expect(app.accessibility(text("provider-long"))?.name).toContain("Review Service doesn't serve change diffs");
    expect(app.count("role:button")).toBe(0);
    expect(app.count("role:link")).toBe(0);
  });

  test("uses the provider ID or an empty label when the descriptor is unavailable", async () => {
    const app = await openUnit(unit, {}, { locale: "en" });
    expect(app.accessibility(text("narrow"))?.name).toContain("custom-forge doesn't serve pull request diffs");
    expect(app.accessibility(text("provider-null"))?.name).toBe(
      "doesn't serve pull request diffs, so they can't be shown or walked through here",
    );
  });
});
