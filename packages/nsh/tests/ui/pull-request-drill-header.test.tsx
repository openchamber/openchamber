import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { pullRequestDrillHeaderStates } from "../../src/ui/pull-request-drill-header.states";
import reactDark from "../../units/pull-request-drill-header/react.dark.layout.json";
import reactLight from "../../units/pull-request-drill-header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = pullRequestDrillHeaderStates.flatMap((state) => [state.id, `${state.id}-refresh`]);

describe("PullRequestDrillHeader", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every header is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("pull-request-drill-header", { colorScheme: scheme });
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
    const app = await openUnit("pull-request-drill-header");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("the title joins the reference, the revision and the entry's title; the meta is head → base or the fork", async () => {
    const app = await openUnit("pull-request-drill-header");
    const texts = app.texts();
    expect(texts).toContain("#1842 Lock the cache before the read so two writers cannot both commit");
    expect(texts).toContain("#1842 @a1b2c3d Lock the cache before the read so two writers cannot both commit");
    expect(texts).toContain("feature/cache-lock → main");
    expect(texts).toContain("contributor/repo");
    expect(texts).toContain("!12");
  });

  test("refresh is a named button that refreshes once and waits while refreshing", async () => {
    const app = await openUnit("pull-request-drill-header");
    expect(app.accessibility("id:pr-drill-entry-refresh")?.name).toBe(t("session.githubIssuePicker.actions.refresh"));
    await app.press("id:pr-drill-entry-refresh");
    expect(probeCount(app, "pr-drill-entry:refresh")).toBe(1);
    expect(app.enabled("id:pr-drill-loading-refresh")).toBe(false);
  });
});
