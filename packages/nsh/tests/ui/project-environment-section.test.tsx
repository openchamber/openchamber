import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { projectEnvironmentSectionStates } from "../../src/ui/project-environment-section.states";
import reactDark from "../../units/project-environment-section/react.dark.layout.json";
import reactLight from "../../units/project-environment-section/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";
import { heightAroundTexts } from "../helpers/wrapped-text";

const states = [...projectEnvironmentSectionStates];
const section = (key: string) => `project-environment-section-${key}`;
const WRAPPED = ["load-failed", "variables-empty", "command-status", "agents-description"];
/** A long variable name leaves its buttons no room, so they take a line of their own: 24 more. The host's narrower letters keep them on one. */
const LONG_NAME = `${section("long")}-variables`;
const COMMAND = (key: string) => `id:${section(key)}-command-input >> label:Environment command`;

const ready = async () => {
  const app = await openUnit("project-environment-section");
  await app.waitFor(`id:${section("applied")}-command-run`);
  return app;
};

describe("ProjectEnvironmentSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("project-environment-section", { colorScheme: scheme });
      await app.waitFor(`id:${section("applied")}-command-run`);
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        const reactHeight = (testID: string) => react.nodes.find((node: { testID: string | null }) => node.testID === testID)?.bounds.height;
        const texts = WRAPPED.map((part) => `${id}-${part}`).filter((text) => reactHeight(text) !== undefined);
        const names = (height?: number) => {
          if (id !== section("long")) return 0;
          expect([76, 100]).toContain(height);
          return height ?? Number.NaN;
        };
        const around = (height: (testID: string) => number | undefined) => heightAroundTexts(height(id), texts.map((text) => ({ height: height(text), line: 18 }))) - names(height(LONG_NAME));
        expectReactBox({ id, height: around((testID) => app.layout(`id:${testID}`)?.height), fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: around(reactHeight), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await ready();
    expectReactTexts(app, reactLight.nodes);
  });

  test("reads the project's environment once", async () => {
    const app = await ready();
    for (const { id, projectId } of states) expect({ id, reads: probeCount(app, `${id}:fetch:${projectId}`) }).toEqual({ id, reads: 1 });
  });

  test("a failed read says so instead of the editor", async () => {
    const app = await ready();
    expect(app.shows(`id:${section("failed")}-load-failed`)).toBe(true);
    expect(app.shows(`id:${section("failed")}-command`)).toBe(false);
    expect(app.enabled(COMMAND("loading"))).toBe(false);
  });

  test("the last run's status says what happened", async () => {
    const app = await ready();
    const texts = app.texts();
    expect(texts).toContain("Last run added 3 variables.");
    expect(texts).toContain("Last run took more than 15 seconds and was stopped. Nothing from it is applied.");
    expect(texts).toContain("Last run failed with exit code 2. Nothing from it is applied.");
    expect(texts).toContain("Last run was stopped. Nothing from it is applied.");
    expect(app.shows(`id:${section("empty")}-command-status`)).toBe(false);
    expect(app.shows(`id:${section("empty")}-command-run`)).toBe(false);
  });

  test("an edited command shows Save, saves trimmed and runs it", async () => {
    const app = await ready();
    await app.type(COMMAND("applied"), " --strict ");
    await app.waitFor(`id:${section("applied")}-command-save`);
    await app.press(`id:${section("applied")}-command-save`);
    await app.waitUntil(() => probeCount(app, `${section("applied")}:reload:project-applied`) === 1);
    expect(probeCount(app, `${section("applied")}:update:{"command":"direnv export json --strict"}`)).toBe(1);
    await app.waitUntil(() => app.texts().includes("Last run added 1 variable."));
  });

  test("Run again reloads once", async () => {
    const app = await ready();
    expect(app.accessibility(`id:${section("applied")}-command-run`)).toMatchObject({ role: "button", name: "Run again" });
    await app.press(`id:${section("applied")}-command-run`);
    await app.waitUntil(() => probeCount(app, `${section("applied")}:reload:project-applied`) === 1);
  });

  test("the agents switch saves its new value", async () => {
    const app = await ready();
    await app.press(`id:${section("secrets")}-agents`);
    await app.waitUntil(() => probeCount(app, `${section("secrets")}:update:{"agents":true}`) === 1);
  });
});
