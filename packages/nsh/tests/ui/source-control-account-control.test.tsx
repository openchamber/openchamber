import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { sourceControlAccountControlStates } from "../../src/ui/source-control-account-control.states";
import reactDark from "../../units/source-control-account-control/react.dark.layout.json";
import reactLight from "../../units/source-control-account-control/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...sourceControlAccountControlStates];
const many = "source-control-account-control-many";

describe("SourceControlAccountControl", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("source-control-account-control", { colorScheme: scheme });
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
    const app = await openUnit("source-control-account-control");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a disconnected host draws nothing", async () => {
    const app = await openUnit("source-control-account-control");
    expect(app.count("id:source-control-account-control-disconnected")).toBe(0);
  });

  test("one account is an avatar named after the login, not a button", async () => {
    const app = await openUnit("source-control-account-control");
    expect(app.accessibility("id:source-control-account-control-avatar-avatar")?.name).toBe("octocat avatar");
    expect(app.accessibility("id:source-control-account-control-avatar")?.role ?? null).not.toBe("button");
  });

  test("several accounts make a button that opens the accounts menu", async () => {
    const app = await openUnit("source-control-account-control");
    const trigger = app.accessibility(`id:${many}`);
    expect({ role: trigger?.role, name: trigger?.name }).toEqual({ role: "button", name: "GitHub: octocat" });
    await app.press(`id:${many}`);
    await app.waitFor(`id:${many}-menu`);
    expect(app.texts()).toContain("GitHub Accounts");
    expect(app.texts()).toContain("Mona Lisa Octocat of the very long display name");
  });

  test("choosing another account switches to it once; the current one does nothing", async () => {
    const app = await openUnit("source-control-account-control");
    await app.press(`id:${many}`);
    await app.waitFor(`id:${many}-menu`);
    await app.press(`id:${many}-account-many.github.example.com-work`);
    expect((app.storage()["__probe__"] ?? "")).not.toContain(`switch:${many}`);
    await app.press(`id:${many}`);
    await app.waitFor(`id:${many}-menu`);
    await app.press(`id:${many}-account-many.github.example.com-personal`);
    await app.waitUntil(() => probeCount(app, `switch:${many}:many.github.example.com-personal`) === 1);
  });
});
