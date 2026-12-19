import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { repositoryBindingEditorsStates } from "../../src/ui/repository-binding-editors.states";
import reactDark from "../../units/repository-binding-editors/react.dark.layout.json";
import reactLight from "../../units/repository-binding-editors/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = repositoryBindingEditorsStates.flatMap(({ id }) => [id, `${id}-trigger`]);
const AUX = "repository-binding-editors-auxiliary";

describe("RepositoryBindingEditors", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("repository-binding-editors", { colorScheme: scheme });
      for (const id of ids) {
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
    const app = await openUnit("repository-binding-editors");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("remote grants draw nothing without a repository read", async () => {
    const app = await openUnit("repository-binding-editors");
    expect(app.count("id:repository-binding-editors-grants")).toBe(0);
  });

  test("the hydration settings open from their title, load identities, and wait for a remote", async () => {
    const app = await openUnit("repository-binding-editors");
    expect(app.texts()).toContain("Submodules and Git LFS");
    expect(app.accessibility(`id:${AUX}-trigger`)?.expanded).toBe(false);
    await app.press(`id:${AUX}-trigger`);
    await app.waitFor(`id:${AUX}-retry`);
    expect(app.accessibility(`id:${AUX}-trigger`)?.expanded).toBe(true);
    expect(probeCount(app, `${AUX}:load-identities`)).toBe(1);
    expect(app.enabled(`id:${AUX}-retry`)).toBe(false);
    expect(app.count(`id:${AUX}-save`)).toBe(0);
  });
});
