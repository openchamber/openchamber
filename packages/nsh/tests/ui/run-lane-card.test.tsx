import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { t } from "../../src/lib/i18n";
import { runLaneCardStates } from "../../src/ui/run-lane-card.states";
import reactDark from "../../units/run-lane-card/react.dark.layout.json";
import reactLight from "../../units/run-lane-card/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = runLaneCardStates.flatMap((state) => [state.id, `${state.id}-frame`, `${state.id}-body`, `${state.id}-meta`, `${state.id}-actions`, `${state.id}-open-chat`]);

describe("RunLaneCard", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("run-lane-card", { colorScheme: scheme });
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
    const app = await openUnit("run-lane-card");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the body says what the lane waits on or what it replied", async () => {
    const app = await openUnit("run-lane-card");
    const texts = app.texts();
    expect(texts).toContain(t("multirun.overview.card.body.permission"));
    expect(texts).toContain("The provider refused the request.");
    expect(texts).toContain(t("multirun.overview.card.changesUnavailable"));
    expect(texts).toContain(t("multirun.overview.card.noChanges"));
    expect(texts).toContain(t("multirun.overview.card.filesPlural", { count: 3 }).replace(/^/, "· "));
    expect(texts).toContain("2m 5s");
  });

  test("a fuse-source card is a labelled checkbox that toggles once", async () => {
    const app = await openUnit("run-lane-card");
    const node = app.accessibility("id:lane-fuse-checked");
    expect({ role: node?.role, label: node?.label, checked: node?.checked }).toEqual({
      role: "checkbox", label: t("multirun.overview.card.selectAria", { name: "Claude Sonnet" }), checked: "true",
    });
    await app.press("id:lane-fuse-excluded");
    expect(probeCount(app, "lane-fuse-excluded-toggle")).toBe(1);
    expect(app.count("id:lane-fuse-checked-actions")).toBe(0);
  });

  test("card actions run once each and are labelled", async () => {
    const app = await openUnit("run-lane-card");
    await app.press("id:lane-finished-open-chat");
    await app.press("id:lane-finished-keep");
    await app.press("id:lane-finished-diff");
    await app.press("id:lane-finished-detach");
    await app.press("id:lane-finished-archive");
    for (const name of ["chat", "keep", "diff", "detach", "archive"]) expect(probeCount(app, `lane-finished-${name}`)).toBe(1);
    expect(app.accessibility("id:lane-finished-archive")?.label).toBe(t("multirun.overview.card.archive"));
    expect(app.count("id:lane-permission-keep")).toBe(0);
  });

  test("a goal shows its mark with the goal's label", async () => {
    const app = await openUnit("run-lane-card");
    expect(app.accessibility("id:lane-goal-goal")?.label).toBe(t("chat.goal.mark.complete"));
  });
});
