import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/use-session-row-menus/react.dark.layout.json";
import reactLight from "../../units/use-session-row-menus/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "use-session-row-menus";
const open = (state: string) => openUnit(unit, {}, { state });

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the Rename item matches React's height, ${colorScheme}`, async () => {
    const app = await openUnit(unit, { colorScheme });
    const node = reference.nodes.find((entry: { testID: string | null }) => entry.testID === "row-menu-rename");
    expect(node).toBeDefined();
    const actual = app.layout("id:row-menu-rename");
    expect(actual).not.toBeNull();
    expectReactBox({ id: node?.testID, height: actual?.height }, { id: node?.testID, height: node?.bounds.height });
  });
}

for (const state of ["overflow", "context", "legacy-context"]) {
  test(`${state} closes and passes the session and row occurrence to Rename`, async () => {
    const app = await open(state);
    const rename = app.accessibility("id:row-menu-rename");
    expect(rename?.role).toBe("menuitem");
    expect(rename?.label).toContain("Rename");
    await app.press("id:row-menu-rename");
    await app.waitUntil(() => app.count("id:row-rename-input") === 1);
    expect(app.value("id:row-rename-input")).toBe("Review session");
    expect(probeCount(app, "editing:target")).toBe(1);
    expect(probeCount(app, "row:row:target")).toBe(1);
    expect(probeCount(app, "focus-return:false")).toBe(1);
    expect(probeCount(app, "menu:closed")).toBe(state === "legacy-context" ? 0 : 1);
  });
}

test("Escape closes overflow without editing and the same row can reopen it", async () => {
  const app = await open("overflow");
  await app.keyboard.press("escape");
  expect(probeCount(app, "menu:closed")).toBe(1);
  expect(app.count("id:row-rename-input")).toBe(0);
  await app.press("id:row-overflow-trigger");
  expect(probeCount(app, "menu:overflow-target")).toBe(1);
  expect(app.enabled("id:row-menu-rename")).toBe(true);
});

test("archive, restore and hard delete preserve the source bucket", async () => {
  const active = await open("active-bucket");
  expect(active.count("id:row-menu-restore")).toBe(0);
  await active.press("id:row-menu-archive");
  expect(probeCount(active, "archive:target:false")).toBe(1);

  const archived = await open("archived");
  await archived.press("id:row-menu-restore");
  expect(probeCount(archived, "restore:target")).toBe(1);
  await archived.press("id:row-overflow-trigger");
  await archived.press("id:row-menu-delete");
  expect(probeCount(archived, "delete:target:true")).toBe(1);
});
