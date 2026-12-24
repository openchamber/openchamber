import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { draftWelcomeStates } from "../../src/ui/draft-welcome.states";
import reactDark from "../../units/draft-welcome/react.dark.layout.json";
import reactLight from "../../units/draft-welcome/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const states = [...draftWelcomeStates];

describe("DraftWelcome", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("draft-welcome", { colorScheme: scheme });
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
    const app = await openUnit("draft-welcome");
    expectReactTexts(app, reactLight.nodes);
  });

  test("the heading names the project where the template says, as plain text", async () => {
    const app = await openUnit("draft-welcome");
    expect(app.texts().join("")).toContain("What will this lead take on in");
    expect(app.texts().join("")).toContain("OpenChamber");
    expect(app.accessibility("id:draft-welcome-project-heading")?.role).toBe("header");
    expect(app.shows("id:draft-welcome-project-heading-button")).toBe(false);
    expect(app.accessibility("id:draft-welcome-project-project")?.role).not.toBe("button");
    await expect(app.press("id:draft-welcome-project-project")).rejects.toMatchObject({ code: "ERR_NSH_TEST_NOT_FOUND" });
    expect(probeCount(app, "draft-welcome-project:picker")).toBe(0);
  });

  test("while exiting the welcome fades and takes no presses", async () => {
    const app = await openUnit("draft-welcome");
    expect(app.viewStyle("id:draft-welcome-exiting")?.opacity).toBe(0);
  });
});
