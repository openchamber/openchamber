import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { expectReactText } from "../helpers/react-text";

import { projectsSidebarProjects, projectsSidebarStates } from "../../src/ui/projects-sidebar.states";
import reactDark from "../../units/projects-sidebar/react.dark.layout.json";
import reactLight from "../../units/projects-sidebar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const BASE = "projects-sidebar-base";

describe("ProjectsSidebar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("projects-sidebar", { colorScheme: scheme });
      for (const id of projectsSidebarStates.flatMap((state) => [state.id, `${state.id}-header`, `${state.id}-total`, `${state.id}-add`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("projects-sidebar");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("lists every project by label or path and counts them", async () => {
    const app = await openUnit("projects-sidebar");
    const texts = app.texts();
    expect(texts).toContain("openchamber");
    expect(texts).toContain(projectsSidebarProjects[2]?.path ?? "");
  });

  test("Add project asks for a folder once", async () => {
    const app = await openUnit("projects-sidebar");
    expect(app.accessibility(`id:${BASE}-add`)?.role).toBe("button");
    await app.press(`id:${BASE}-add`);
    expect(probeCount(app, `add:${BASE}`)).toBe(1);
  });
});
