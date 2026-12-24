import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { runSidebarRowStates } from "../../src/ui/run-sidebar-row.states";
import reactDark from "../../units/run-sidebar-row/react.dark.layout.json";
import reactLight from "../../units/run-sidebar-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...runSidebarRowStates];
const compact = "run-sidebar-row-compact";

describe("RunSidebarRow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("run-sidebar-row", { colorScheme: scheme });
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
    const app = await openUnit("run-sidebar-row");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("the row opens the run, once, and is named for it", async () => {
    const app = await openUnit("run-sidebar-row");
    expect(app.accessibility(`id:${compact}-open`)?.name).toBe("Open parallel run Compare login fixes");
    await app.press(`id:${compact}-open`);
    expect(probeCount(app, `${compact}:open`)).toBe(1);
  });

  test("a detailed row counts its lanes", async () => {
    const app = await openUnit("run-sidebar-row");
    expect(app.texts()).toContain("0 runs");
  });

  test("the menu opens the overview, renames and archives", async () => {
    const app = await openUnit("run-sidebar-row");
    const actions = "run-sidebar-row-actions";
    await app.press(`id:${actions}-menu-trigger`);
    await app.press(`id:${actions}-dropdown-overview`);
    expect(probeCount(app, `${actions}:overview`)).toBe(1);
    await app.press(`id:${actions}-menu-trigger`);
    await app.press(`id:${actions}-dropdown-archive`);
    expect(probeCount(app, `${actions}:archive`)).toBe(1);
    await app.press(`id:${actions}-menu-trigger`);
    await app.press(`id:${actions}-dropdown-rename`);
    expect(app.shows(`id:${actions}-rename-input`)).toBe(true);
    expect(app.value(`id:${actions}-rename-input`)).toBe("Refactor the sync layer");
    await app.type(`id:${actions}-rename-input`, "Sync rewrite");
    await app.submit(`id:${actions}-rename-input`);
    expect(probeCount(app, `${actions}:rename:Sync rewrite`)).toBe(1);
    expect(app.count(`id:${actions}-rename`)).toBe(0);
    await app.press(`id:${actions}-menu-trigger`);
    await app.press(`id:${actions}-dropdown-rename`);
    await app.press(`id:${actions}-rename-cancel`);
    expect(app.count(`id:${actions}-rename`)).toBe(0);
  });
});
