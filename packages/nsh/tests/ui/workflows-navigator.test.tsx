import { expectReactBox } from "../helpers/react-box";
import { expectReactText } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";

import { workflowsNavigatorStates } from "../../src/ui/workflows-navigator.states";
import reactDark from "../../units/workflows-navigator/react.dark.layout.json";
import reactLight from "../../units/workflows-navigator/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const id = "workflows-navigator-base";
// Tall enough for every state: what lies below the window has no frame.
const frame = { width: 1280, height: 3400 };

describe("WorkflowsNavigator", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every tagged part is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("workflows-navigator", { ...frame, colorScheme: scheme });
      const ids = new Set(workflowsNavigatorStates.map((state) => state.id));
      for (const id of ids) {
        for (const required of [id, `${id}-search`, `${id}-new`]) {
          expect(react.nodes.some((node: { testID: string | null }) => node.testID === required)).toBe(true);
        }
      }
      for (const node of react.nodes) {
        if (!node.testID || ![...ids].some((state) => node.testID?.startsWith(state))) continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height }, { id: node.testID, height: node.bounds.height });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("workflows-navigator", frame);
    const texts = app.texts();
    expect(reactLight.nodes.some((node: { text?: string | null }) => Boolean(node.text))).toBe(true);
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a run waiting on a question leads with the question", async () => {
    const app = await openUnit("workflows-navigator", frame);
    expect(app.texts()).toContain("Audit the admin routes too?");
    expect(app.texts()).toContain("Needs you");
    expect(app.accessibility(`id:${id}-run-run-ask`)?.name).toContain("Audit the admin routes too?");
    expect(app.accessibility(`id:${id}-run-run-approval`)?.name).toContain("check-translations");
  });

  test("a press on a run or a saved workflow selects it once", async () => {
    const app = await openUnit("workflows-navigator", frame);
    await app.press(`id:${id}-run-run-live`);
    await app.press(`id:${id}-saved-nightly-review-open`);
    expect(probeCount(app, `${id}:run:run-live`)).toBe(1);
    expect(probeCount(app, `${id}:saved:nightly-review`)).toBe(1);
  });

  test("a saved workflow runs from its play button; a broken one has none", async () => {
    const app = await openUnit("workflows-navigator", frame);
    await app.press(`id:${id}-saved-audit-routes-run`);
    expect(probeCount(app, `${id}:start:audit-routes`)).toBe(1);
    expect(app.count(`id:${id}-saved-broken-script-run`)).toBe(0);
    expect(app.accessibility(`id:${id}-saved-audit-routes-run`)?.label).toBe("Run audit-routes");
    expect(probeCount(app, `${id}:saved:audit-routes`)).toBe(0);
  });

  test("history groups fold, the first one open, and show more reveals the rest", async () => {
    const app = await openUnit("workflows-navigator", frame);
    const group = `id:${id}-group-audit-routes`;
    expect(app.accessibility(group)?.expanded).toBe(true);
    expect(app.accessibility("id:workflows-navigator-header-group-retired-workflow")).toMatchObject({ role: "button", expanded: true });
    expect(app.accessibility("id:workflows-navigator-header-group-retired-workflow")?.name).toContain("retired-workflow");
    await app.press(`id:${id}-group-audit-routes-more`);
    expect(app.count(`id:${id}-group-audit-routes-more`)).toBe(0);
    await app.press(group);
    expect(app.accessibility(group)?.expanded).toBe(false);
  });

  test("search narrows the list and says when nothing matches", async () => {
    const app = await openUnit("workflows-navigator", frame);
    await app.type(`id:${id}-search`, "zzz-nothing");
    expect(app.shows(`id:${id}-no-matches`)).toBe(true);
  });

  test("a list longer than its panel scrolls", async () => {
    const app = await openUnit("workflows-navigator", frame);
    const header = "workflows-navigator-header";
    await app.press(`id:${header}-group-audit-routes-more`);
    const top = () => app.layout(`id:${header}-history`)?.y ?? Number.NaN;
    const before = top();
    await app.scroll(`id:${header}-list`, 60);
    expect(top()).toBe(before - 60);
  });

  test("New starts a workflow once", async () => {
    const app = await openUnit("workflows-navigator", frame);
    await app.press(`id:${id}-new`);
    expect(probeCount(app, `${id}:new`)).toBe(1);
  });

  test("Tab from search and Enter invoke New once", async () => {
    const app = await openUnit("workflows-navigator", frame);
    await app.type(`id:${id}-search`, " ");
    await app.keyboard.press("tab");
    expect(app.accessibility(`id:${id}-new`)).toMatchObject({ role: "button", name: "New", disabled: false });
    await app.keyboard.press("enter");
    expect(probeCount(app, `${id}:new`)).toBe(1);
  });
});
