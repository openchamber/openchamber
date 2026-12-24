import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { spaceActionsStates } from "../../src/ui/space-actions.states";
import reactDark from "../../units/space-actions/react.dark.layout.json";
import reactLight from "../../units/space-actions/react.light.layout.json";
import { openUnit, pressDisabled, probeCount } from "../helpers/open-unit";

const states = [...spaceActionsStates];
const id = (name: string) => `space-actions-${name}`;

describe("SpaceActions", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("space-actions", { colorScheme: scheme });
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

  test("shows React's texts", async () => {
    const app = await openUnit("space-actions");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("a running space offers apply, access, the restarts, stop and remove", async () => {
    const app = await openUnit("space-actions");
    for (const key of ["apply", "access", "restart_opencode", "restart", "stop", "remove"]) {
      expect({ key, shown: app.count(`id:${id("running")}-${key}`) }).toEqual({ key, shown: 1 });
    }
    expect(app.count(`id:${id("missing")}-apply`)).toBe(0);
    expect(app.count(`id:${id("missing")}-remove`)).toBe(1);
    expect(app.count(`id:${id("omit")}-apply`)).toBe(0);
    expect(app.count(`id:${id("omit")}-remove`)).toBe(0);
  });

  test("each item calls its action once, and a busy space disables everything but access", async () => {
    const app = await openUnit("space-actions");
    await app.press(`id:${id("running")}-apply`);
    await app.press(`id:${id("running")}-access`);
    await app.press(`id:${id("running")}-remove`);
    expect(probeCount(app, `apply:${id("running")}`)).toBe(1);
    expect(probeCount(app, `access:${id("running")}`)).toBe(1);
    expect(probeCount(app, `pick:${id("running")}:remove`)).toBe(1);
    await pressDisabled(app, `id:${id("busy")}-stop`);
    expect(probeCount(app, `pick:${id("busy")}:stop`)).toBe(0);
    expect(app.accessibility(`id:${id("busy")}-access`)?.disabled).toBe(false);
  });

  test("the menu button is named after the space and opens the menu", async () => {
    const app = await openUnit("space-actions");
    const trigger = app.accessibility(`id:${id("menu")}`);
    expect(trigger?.role).toBe("button");
    await app.press(`id:${id("menu")}`);
    await app.waitFor(`id:${id("menu")}-remove`);
    await app.press(`id:${id("menu")}-remove`);
    expect(probeCount(app, `pick:${id("menu")}:remove`)).toBe(1);
  });
});
