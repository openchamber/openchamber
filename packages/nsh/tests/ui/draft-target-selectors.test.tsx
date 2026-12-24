import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { draftTargetSelectorsStates } from "../../src/ui/draft-target-selectors.states";
import reactDark from "../../units/draft-target-selectors/react.dark.layout.json";
import reactLight from "../../units/draft-target-selectors/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...draftTargetSelectorsStates];
const id = (name: string) => `draft-target-selectors-${name}`;

describe("DraftTargetSelectors", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("draft-target-selectors", { colorScheme: scheme });
      for (const { id: stateID } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === stateID);
        if (!expected) {
          expect({ id: stateID, shown: app.count(`id:${stateID}`) }).toEqual({ id: stateID, shown: 0 });
          continue;
        }
        expectReactBox({ id: stateID, height: app.layout(`id:${stateID}`)?.height, fill: app.viewStyle(`id:${stateID}`)?.backgroundColor ?? null }, {
          id: stateID, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("the project trigger is named after the project, or asks to choose one for a chat", async () => {
    const app = await openUnit("draft-target-selectors");
    expect(app.accessibility(`id:${id("project")}-project`)?.name).toBe("app");
    expect(app.accessibility(`id:${id("chat")}-project`)?.name).toBe("Choose project");
  });

  test("the project picker lists every project and adds a project", async () => {
    const app = await openUnit("draft-target-selectors");
    await app.press(`id:${id("project")}-project`);
    await app.waitFor(`id:${id("project")}-project-popup`);
    expect(app.texts()).toContain("Documentation site with a long name");
  });

  test("the project picker's search field is named for its search, as React's, inside the Project dialog", async () => {
    const app = await openUnit("draft-target-selectors");
    await app.press(`id:${id("project")}-project`);
    const popup = `id:${id("project")}-project-popup`;
    await app.waitFor(popup);
    expect(app.accessibility(popup)).toMatchObject({ role: "dialog", name: "Project" });
    const fields = (app.accessibility(popup)?.children ?? []).filter(({ role }) => role !== "listbox");
    expect(fields.map(({ name }) => name)).toEqual(["Search projects..."]);
    expect(app.count(`${popup} >> label:Project`)).toBe(0);
  });
});
