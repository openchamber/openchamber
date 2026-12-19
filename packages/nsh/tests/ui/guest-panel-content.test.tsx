import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { guestPanelContentStates } from "../../src/ui/guest-panel-content.states";
import reactDark from "../../units/guest-panel-content/react.dark.layout.json";
import reactLight from "../../units/guest-panel-content/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

const ids = guestPanelContentStates.flatMap((state) => [
  `${state.id}-frame`,
  ...(state.id === "guest-unmounted" ? [] : [state.id]),
  ...(state.sharedSurface && state.docking ? [`${state.id}-page`, `${state.id}-surface`] : []),
  ...(state.sharedSurface && state.docking && state.surfaceMounted ? [`${state.id}-pane`] : []),
]);

describe("GuestPanelContent", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("guest-panel-content", { colorScheme: scheme, height: 2000 });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        const native = app.layout(`id:${id}`);
        if (!expected || !native) throw new Error(`Expected ${id} in both fixtures`);
        expectReactBox({ id, height: native.height, width: native.width, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, width: expected.bounds.width, fill: expected.background,
        });
      }
    });
  }

  test("a docked page takes its size, at least the minimum and at most half the panel", async () => {
    const app = await openUnit("guest-panel-content");
    expect(app.layout("id:guest-dock-top-page")?.height).toBe(120);
    expect(app.layout("id:guest-dock-bottom-page")?.height).toBe(24);
    expect(app.layout("id:guest-dock-left-page")?.width).toBe(160);
    expect(app.layout("id:guest-dock-right-rtl-page")?.width).toBe(120);
  });

  test("the page sits on its dock side and shares the remaining space", async () => {
    const app = await openUnit("guest-panel-content", { height: 2000 });
    for (const [id, axis, size, pageFirst] of [
      ["guest-dock-top", "y", "height", true],
      ["guest-dock-bottom", "y", "height", false],
      ["guest-dock-left", "x", "width", true],
      ["guest-dock-right-rtl", "x", "width", true],
    ] as const) {
      const page = app.layout(`id:${id}-page`);
      const surface = app.layout(`id:${id}-surface`);
      if (!page || !surface) throw new Error(`Missing the page or surface for ${id}`);
      expect(pageFirst ? page[axis] + page[size] : surface[axis] + surface[size]).toBe(
        pageFirst ? surface[axis] : page[axis],
      );
    }
    expect(app.shows("id:guest-dock-bottom-pane")).toBe(false);
  });

  test("private pages ignore docking and an undocked shared panel renders only its mounted surface", async () => {
    const app = await openUnit("guest-panel-content", { height: 2000 });
    expect(app.shows("id:guest-private")).toBe(true);
    expect(app.shows("id:guest-private-with-dock")).toBe(true);
    expect(app.shows("id:guest-private-with-dock-page")).toBe(false);
    expect(app.shows("id:guest-shared")).toBe(true);
    expect(app.shows("id:guest-shared-page")).toBe(false);
    expect(app.shows("id:guest-unmounted")).toBe(false);
  });

  test("the narrow RTL surface calls out an unavailable guest in Arabic", async () => {
    const app = await openUnit("guest-panel-content-translated");
    expect(app.layout("id:guest-dock-right-rtl-page")?.width).toBe(120);
    expect(app.texts()).toContain("عرض هذه الإضافة غير متاح. تحقق من أنها مفعّلة وموافق عليها في الإعدادات → الإضافات.");
  });
});
