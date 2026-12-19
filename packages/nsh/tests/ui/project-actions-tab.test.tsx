import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { projectActionsTabStates } from "../../src/ui/project-actions-tab.states";
import reactDark from "../../units/project-actions-tab/react.dark.layout.json";
import reactLight from "../../units/project-actions-tab/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...projectActionsTabStates];
const ready = "project-actions-tab-ready";

describe("ProjectActionsTab", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("project-actions-tab", { colorScheme: scheme });
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("project-actions-tab");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("shared actions come first, then personal ones, each with its command", async () => {
    const app = await openUnit("project-actions-tab");
    expect(app.accessibility(`id:${ready}-action-dev-name`)?.name).toBe("Dev server");
    expect(app.accessibility(`id:${ready}-action-dev-command`)?.name).toBe("bun run dev");
    expect(app.shows(`id:${ready}-action-deploy`)).toBe(true);
    expect(app.layout(`id:${ready}-action-dev`)?.y ?? 0).toBeLessThan(app.layout(`id:${ready}-action-deploy`)?.y ?? 0);
    expect(app.accessibility(`id:${ready}-new`)?.name).toBe("New action");
  });

  test("an unreadable shared config says why", async () => {
    const app = await openUnit("project-actions-tab");
    expect(app.texts()).toContain("The project config in .openchamber/project.json could not be read: Unexpected token } in JSON");
  });

  test("hiding a shared action for me writes the hidden list and reloads", async () => {
    const app = await openUnit("project-actions-tab");
    await app.press(`id:${ready}-action-dev-menu-trigger`);
    await app.press(`id:${ready}-action-dev-menu-0`);
    await app.waitUntil(() => probeCount(app, `${ready}:reload`) === 1);
    expect(probeCount(app, `${ready}:hiddenSharedActionIds`)).toBe(1);
  });

  test("deleting a shared action asks first; a personal one is deleted at once", async () => {
    const app = await openUnit("project-actions-tab");
    await app.press(`id:${ready}-action-dev-menu-trigger`);
    await app.press(`id:${ready}-action-dev-menu-1`);
    expect(app.shows(`id:${ready}-confirm-popup`)).toBe(true);
    await app.press(`id:${ready}-confirm-decline`);
    expect(probeCount(app, `${ready}:sharedActions`)).toBe(0);
    await app.press(`id:${ready}-action-deploy-menu-trigger`);
    await app.press(`id:${ready}-action-deploy-menu-0`);
    await app.waitUntil(() => probeCount(app, `${ready}:personalActions`) === 1);
  });
});
