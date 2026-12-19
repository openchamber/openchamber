import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { gitHubComAccountSectionStates } from "../../src/ui/git-hub-com-account-section.states";
import reactDark from "../../units/git-hub-com-account-section/react.dark.layout.json";
import reactLight from "../../units/git-hub-com-account-section/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const parts = ["use-account-two", "reauthenticate-account-two", "remove-account-one", "remove-account-two", "connect"];
const ids = gitHubComAccountSectionStates.flatMap(({ id }) => [id, ...parts.map((part) => `${id}-${part}`)]);
const BASE = "git-hub-com-account-section-base";

describe("GitHubComAccountSection", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("git-hub-com-account-section", { colorScheme: scheme });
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
    const app = await openUnit("git-hub-com-account-section");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a connected account shows its actions: a CLI account to use and to re-authenticate, an OAuth one to remove", async () => {
    const app = await openUnit("git-hub-com-account-section");
    for (const part of parts) expect(app.count(`id:${BASE}-${part}`)).toBe(1);
    expect(app.texts()).toContain("Add account");
    expect(app.count(`id:${BASE}-not-connected`)).toBe(0);
    expect(app.count(`id:${BASE}-refresh-error`)).toBe(0);
  });

  test("a checked status does not refresh on mount", async () => {
    const app = await openUnit("git-hub-com-account-section");
    expect(app.storage()["__probe__"]?.includes(`${BASE}:refresh`) ?? false).toBe(false);
  });
});
