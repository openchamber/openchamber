import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { settingsSortableVisibilityListStates } from "../../src/ui/settings-sortable-visibility-list.states";
import reactDark from "../../units/settings-sortable-visibility-list/react.dark.layout.json";
import reactLight from "../../units/settings-sortable-visibility-list/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...settingsSortableVisibilityListStates];
const BASE = "sortable-visibility-base";
const ORDER = "files,git,terminal,browser,notes";

describe("SettingsSortableVisibilityList", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state and row is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("settings-sortable-visibility-list", { colorScheme: scheme });
      const ids = states.flatMap((state) => [
        state.id,
        ...state.items.flatMap((item) => [`${state.id}-row-${item.id}`, `${state.id}-handle-${item.id}`, `${state.id}-check-${item.id}`]),
      ]);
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
    const app = await openUnit("settings-sortable-visibility-list");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("each handle is a button named after its row and described by the drag instructions", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    for (const state of states) {
      for (const item of state.items) {
        expect(app.accessibility(`id:${state.id}-handle-${item.id}`)).toMatchObject({
          role: "button",
          name: t("contextRail.configure.reorder", { label: item.label }),
        });
      }
    }
  });

  test("a group's first row has the divider above it, the others none", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    expect(app.count(`id:${BASE}-divider-browser`)).toBe(1);
    expect(app.count(`id:${BASE}-divider-git`)).toBe(0);
    expect(app.layout(`id:${BASE}-divider-browser`)?.height).toBe(1);
  });

  test("pressing a row toggles its visibility once, and a locked row does nothing", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    await app.press(`id:${BASE}-check-terminal`);
    expect(probeCount(app, `${BASE}:visible:terminal:true`)).toBe(1);
    await app.press(`id:${BASE}-check-git`);
    expect(probeCount(app, `${BASE}:visible:git:false`)).toBe(1);
    await app.press(`id:${BASE}-check-files`).catch(() => undefined);
    expect(probeCount(app, `${BASE}:visible:files:false`)).toBe(0);
  });

  test("dragging a handle down past the next row moves it there and reports the drag", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    const row = app.layout(`id:${BASE}-row-git`);
    await app.drag(`id:${BASE}-handle-git`, { y: (row?.height ?? 36) * 1.2 });
    expect(probeCount(app, `${BASE}:reorder:files,terminal,git,browser,notes`)).toBe(1);
    expect(probeCount(app, `${BASE}:dragging:true`)).toBe(1);
    expect(probeCount(app, `${BASE}:dragging:false`)).toBe(1);
  });

  test("a drag shorter than the activation distance is not a drag", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    await app.drag(`id:${BASE}-handle-git`, { y: 4 });
    expect(probeCount(app, `${BASE}:dragging:true`)).toBe(0);
    expect(app.storage().__probe__ ?? "").not.toContain(`${BASE}:reorder:`);
  });

  test("a drag that ends where it started reorders nothing", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    await app.dragAndHold(`id:${BASE}-handle-git`, { y: 12 });
    await app.drop();
    expect(probeCount(app, `${BASE}:dragging:true`)).toBe(1);
    expect(probeCount(app, `${BASE}:dragging:false`)).toBe(1);
    expect(app.storage().__probe__ ?? "").not.toContain(`${BASE}:reorder:`);
  });

  test("the keyboard picks a row up with Enter, moves it with the arrows and drops it with Enter", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    expect(probeCount(app, `${BASE}:dragging:true`)).toBe(1);
    await app.keyboard.press("down");
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, `${BASE}:reorder:git,terminal,files,browser,notes`)).toBe(1);
    expect(probeCount(app, `${BASE}:dragging:false`)).toBe(1);
  });

  test("a row dropped with the keyboard keeps the focus, so the next Enter picks it up again", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    for (const key of ["tab", "return", "down", "return"]) await app.keyboard.press(key);
    for (const key of ["return", "down", "return"]) await app.keyboard.press(key);
    expect(probeCount(app, `${BASE}:reorder:git,files,terminal,browser,notes`)).toBe(1);
    expect(probeCount(app, `${BASE}:reorder:git,terminal,files,browser,notes`)).toBe(1);
  });

  test("Escape cancels a keyboard drag without reordering", async () => {
    const app = await openUnit("settings-sortable-visibility-list");
    await app.keyboard.press("tab");
    await app.keyboard.press("return");
    await app.keyboard.press("down");
    await app.keyboard.press("escape");
    expect(probeCount(app, `${BASE}:dragging:false`)).toBe(1);
    expect(app.storage().__probe__ ?? "").not.toContain(`${BASE}:reorder:`);
    expect(probeCount(app, `${BASE}:reorder:${ORDER}`)).toBe(0);
  });
});
