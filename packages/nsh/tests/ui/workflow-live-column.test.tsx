import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { agentText, sessionID, workDirectory } from "../../src/ui/workflow-live-column.states";
import reactDark from "../../units/workflow-live-column/react.dark.layout.json";
import reactLight from "../../units/workflow-live-column/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const stateID = (state: string) => `workflow-live-column-${state}`;
const part = (state: string, name: string) => `id:${stateID(state)}-column-${name}`;
const open = (state: string) => openUnit("workflow-live-column", {}, { state: stateID(state) });

describe("WorkflowLiveColumn", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the board matches React's frame and lane heights, fills and text in ${scheme}`, async () => {
      const app = await openUnit("workflow-live-column", { colorScheme: scheme });
      for (const id of [stateID("base"), `${stateID("base")}-column-lane-review`]) {
        const node = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        expect(node).toBeDefined();
        if (!node) continue;
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
      }
      expectReactTexts(app, react.nodes);
    });
  }

  test("the board only counts and shows running agents", async () => {
    const app = await open("base");
    expect(app.texts()).toContain(t("workflows.panel.live.count", { count: 1, total: 2 }));
    expect(app.count(part("base", "lane-build"))).toBe(0);
    expect(app.accessibility(part("base", "lane-review"))?.role).toBe("button");
    const empty = await open("empty");
    expect(empty.texts()).toContain(t("workflows.panel.live.none"));
  });

  test("select and Back pass the agent key and null respectively", async () => {
    const app = await open("base");
    await app.press(part("base", "lane-review"));
    expect(probeCount(app, "selected:review")).toBe(1);
    expect(app.shows(part("base", "focus"))).toBe(true);
    expect(app.accessibility(part("base", "back"))?.name).toBe(t("workflows.panel.live.back"));
    await app.press(part("base", "back"));
    expect(probeCount(app, "selected:none")).toBe(1);
    expect(app.shows(part("base", "lane-review"))).toBe(true);
  });

  test("the lane shows its last two calls and focus shows the full excerpt", async () => {
    const app = await open("trail");
    expect(app.shows(part("trail", "lane-review-call-1"))).toBe(true);
    expect(app.count(part("trail", "lane-review-call-2"))).toBe(0);
    await app.press(part("trail", "lane-review"));
    expect(app.shows(part("trail", "focus-call-2"))).toBe(true);
    expect(app.texts()).toContain(agentText);
    expect(probeCount(app, `history:${sessionID}:${workDirectory}`)).toBe(1);
  });

  for (const kind of ["permission", "question"] as const) {
    test(`a ${kind} opens the waiting child session without selecting the lane`, async () => {
      const app = await open(kind);
      await app.press(part(kind, "lane-review"));
      expect(probeCount(app, `open:${sessionID}:Review the release / Перевірити зміни:${workDirectory}`)).toBe(1);
      expect(probeCount(app, "selected:review")).toBe(0);
      expect(app.count(part(kind, "focus"))).toBe(0);
    });
  }

  test("a replay omits time and billed tokens but keeps the phase and model", async () => {
    const app = await open("replayed");
    expect(app.texts()).toContain("Review · fixture-model");
    expect(app.texts()).not.toContain("2.6s");
    const focused = await open("focus");
    expect(focused.texts()).toContain(`Review · fixture-model · ${t("workflows.panel.summary.tokens", { tokens: "1.5K" })}`);
  });
});
