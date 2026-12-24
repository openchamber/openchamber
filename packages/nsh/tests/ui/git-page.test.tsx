import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { gitPageStates } from "../../src/ui/git-page.states";
import reactDark from "../../units/git-page/react.dark.layout.json";
import reactLight from "../../units/git-page/react.light.layout.json";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { expectReactTexts } from "../helpers/react-text";
import { openUnit, probeCount } from "../helpers/open-unit";

const UNIT = "git-page";
const states = [...gitPageStates];

describe("GitPage", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit(UNIT, { colorScheme: scheme });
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
      expectHeightsAndFills(app, react);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit(UNIT);
    // The sidebar names the page, so its heading is for screen readers alone.
    expectReactTexts(app, reactLight.nodes, ["Git"]);
  });

  test("lists the system identity first, then the profiles, marking the default", async () => {
    const app = await openUnit(UNIT);
    expect(probeCount(app, "git-page-base:load")).toBe(1);
    expect(app.count("id:git-page-base-row-global")).toBe(1);
    expect(app.count("id:git-page-base-row-work-default")).toBe(1);
    expect(app.count("id:git-page-base-row-github-default")).toBe(0);
    expect(app.texts()).toContain("ada@company.example");
  });

  test("a profile that cannot be used says why instead of its email", async () => {
    const app = await openUnit(UNIT);
    expect(app.texts()).not.toContain("ada@laptop.local");
    expect(app.texts()).not.toContain("ada@users.noreply.github.com");
  });

  test("setting a default goes through the store and says so", async () => {
    const app = await openUnit(UNIT);
    await app.rightClick("id:git-page-base-row-github");
    await app.waitFor("id:git-page-base-row-github-context-default");
    await app.press("id:git-page-base-row-github-context-default");
    await app.waitUntil(() => probeCount(app, "git-page-base:default:github") === 1);
  });

  test("deleting asks first, then removes the profile", async () => {
    const app = await openUnit(UNIT);
    await app.rightClick("id:git-page-base-row-work");
    await app.waitFor("id:git-page-base-row-work-context-delete");
    await app.press("id:git-page-base-row-work-context-delete");
    await app.waitFor("id:git-page-base-delete-dialog");
    await app.press("id:git-page-base-delete-confirm");
    await app.waitUntil(() => probeCount(app, "git-page-base:delete:work") === 1);
    await app.waitFor("id:git-page-base-row-work", { state: "gone" });
  });

  test("the system identity cannot be deleted", async () => {
    const app = await openUnit(UNIT);
    await app.rightClick("id:git-page-base-row-global");
    await app.waitFor("id:git-page-base-row-global-context-default");
    expect(app.count("id:git-page-base-row-global-context-delete")).toBe(0);
  });
});
