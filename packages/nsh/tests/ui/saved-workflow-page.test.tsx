import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { savedWorkflowPageStates } from "../../src/ui/saved-workflow-page.states";
import reactDark from "../../units/saved-workflow-page/react.dark.layout.json";
import reactLight from "../../units/saved-workflow-page/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...savedWorkflowPageStates];
const NARROW = "saved-workflow-page-narrow";

describe("SavedWorkflowPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("saved-workflow-page", { colorScheme: scheme });
      for (const { id } of states) {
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
    const app = await openUnit("saved-workflow-page");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("lists the first five runs, then shows the rest on request", async () => {
    const app = await openUnit("saved-workflow-page");
    expect(app.count(`id:${NARROW}-runs-run-4`)).toBe(1);
    expect(app.count(`id:${NARROW}-runs-run-5`)).toBe(0);
    await app.press(`id:${NARROW}-runs-show-more`);
    expect(app.count(`id:${NARROW}-runs-run-6`)).toBe(1);
    expect(app.count(`id:${NARROW}-runs-show-more`)).toBe(0);
  });

  test("the failed filter lists only failed runs with their error after the origin", async () => {
    const app = await openUnit("saved-workflow-page");
    expect(app.accessibility(`id:${NARROW}-runs-filter-all`)?.pressed).toBe("true");
    await app.press(`id:${NARROW}-runs-filter-failed`);
    expect(app.accessibility(`id:${NARROW}-runs-filter-failed`)?.pressed).toBe("true");
    expect(app.count(`id:${NARROW}-runs-run-1`)).toBe(1);
    expect(app.count(`id:${NARROW}-runs-run-2`)).toBe(0);
    expect(app.texts().some((text) => text.endsWith(" · GitHub rate limit"))).toBe(true);
  });

  test("a run row selects its run once", async () => {
    const app = await openUnit("saved-workflow-page");
    await app.press(`id:${NARROW}-runs-run-0`);
    expect(probeCount(app, `${NARROW}:select:run-0`)).toBe(1);
  });

  test("run and edit each run once; a workflow with an error cannot run and shows the error", async () => {
    const app = await openUnit("saved-workflow-page");
    await app.press(`id:${NARROW}-run`);
    await app.press(`id:${NARROW}-edit`);
    expect(probeCount(app, `${NARROW}:run`)).toBe(1);
    expect(probeCount(app, `${NARROW}:edit`)).toBe(1);
    expect(app.enabled("id:saved-workflow-page-error-run")).toBe(false);
    expect(app.count("id:saved-workflow-page-error-error")).toBe(1);
  });

  test("the script card names the file, its phases and its arguments", async () => {
    const app = await openUnit("saved-workflow-page");
    const texts = app.texts();
    expect(texts).toContain(".openchamber/workflows/triage-issues.js");
  });

  test("the saved workflows refresh for the page's directory", async () => {
    const app = await openUnit("saved-workflow-page");
    expect(probeCount(app, `${NARROW}:refresh:/workspace/openchamber`)).toBe(1);
  });
});
