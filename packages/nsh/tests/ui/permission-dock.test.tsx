import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { permissionDockStates } from "../../src/ui/permission-dock.states";
import reactDark from "../../units/permission-dock/react.dark.layout.json";
import reactLight from "../../units/permission-dock/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const states = [...permissionDockStates];
const several = "permission-dock-several";

describe("PermissionDock", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("permission-dock", { colorScheme: scheme });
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

  test("a hidden dock draws nothing", async () => {
    const app = await openUnit("permission-dock");
    expect(app.count("id:permission-dock-hidden")).toBe(0);
  });

  const openWithRoomAbove = () => openUnit("permission-dock", {}, { roomAbove: "480" });

  test("several requests show their progress and a step per request that selects it", async () => {
    const app = await openWithRoomAbove();
    expect(app.accessibility(`id:${several}-progress`)?.name).toBe("1 of 3");
    expect(app.accessibility(`id:${several}-step-0`)?.selected).toBe(true);
    await app.press(`id:${several}-step-2`);
    expect(app.accessibility(`id:${several}-step-2`)?.selected).toBe(true);
    expect(app.accessibility(`id:${several}-progress`)?.name).toBe("3 of 3");
    expect(app.count("id:permission-dock-single-steps")).toBe(0);
  });

  test("the header collapses the dock to its title and expands it again", async () => {
    const app = await openWithRoomAbove();
    const single = "permission-dock-single";
    expect(app.accessibility(`id:${single}-toggle`)?.expanded).toBe(true);
    expect(app.shows(`id:${single}-body`)).toBe(true);
    await app.press(`id:${single}-toggle`);
    expect(app.accessibility(`id:${single}-toggle`)?.expanded).toBe(false);
    expect(app.count(`id:${single}-body`)).toBe(0);
    await app.press(`id:${single}-toggle`);
    expect(app.shows(`id:${single}-body`)).toBe(true);
  });
});
