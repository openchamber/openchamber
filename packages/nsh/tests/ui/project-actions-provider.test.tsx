import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { projectActionsProviderStates, scopeLocalDirectory, scopeProject, scopeRemoteDirectory } from "../../src/ui/project-actions-provider.states";
import reactDark from "../../units/project-actions-provider/react.dark.layout.json";
import reactLight from "../../units/project-actions-provider/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

describe("ProjectActionsProvider", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("project-actions-provider", { colorScheme: scheme });
      await app.waitFor("id:project-actions-provider-base");
      for (const { id, message } of projectActionsProviderStates) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!message) {
          expect(expected).toBeUndefined();
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        if (!expected) throw new Error(`Missing React project actions fixture ${id}`);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("project-actions-provider");
    await app.waitFor("id:project-actions-provider-base");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("passes the local target, suppresses the owner while a space prepares, and retargets when ready", async () => {
    const app = await openUnit("project-actions-provider");
    expect(app.texts()).toContain(JSON.stringify([false, ""]));
    for (const [mode, available, owner, directory] of [
      ["local", true, scopeProject, scopeLocalDirectory],
      ["preparing", false, null, scopeLocalDirectory],
      ["ready", true, scopeProject, scopeRemoteDirectory],
      ["ready-without-owner", false, null, scopeRemoteDirectory],
    ] as const) {
      await app.press(`id:project-scope-${mode}`);
      expect(app.texts()).toContain(JSON.stringify([available, directory]));
      expect(probeCount(app, `scope:${JSON.stringify([owner, directory])}`)).toBe(1);
    }
    expect(app.count("id:project-actions-provider-scope-value")).toBe(1);
  });
});
