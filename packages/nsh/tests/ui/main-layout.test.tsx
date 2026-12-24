import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/main-layout/react.dark.layout.json";
import reactLight from "../../units/main-layout/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = (only: string) => openUnit("main-layout", { width: 1160, height: 740 }, { only });
const chat = "id:main-layout-chat";
const rail = "id:main-layout-rail";
const row = "id:main-layout-row";

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the main view has the React layout height and background in ${colorScheme}`, async () => {
    const app = await openUnit("main-layout", { colorScheme, width: 1160, height: 740 });
    const node = reference.nodes.find((item: { testID: string | null }) => item.testID === "main-layout");
    expect(!!node).toBe(true);
    expectReactBox({ id: node?.testID, height: app.layout("id:main-layout")?.height }, { id: node?.testID, height: node?.bounds.height });
    expectReactBox({ id: "main-layout", fill: app.viewStyle("id:main-layout")?.backgroundColor ?? null }, {
      id: "main-layout", fill: node?.background,
    });
    expect(reference.nodes.some((item: { text?: string }) => item.text === "Select session")).toBe(true);
    expect(app.texts()).toContain("Select session");
    expect(app.count("id:main-layout-main")).toBe(1);
  });
}

test("the detached rail keeps the configured dock and the embedded one takes no room without an open folder", async () => {
  for (const reference of [reactLight, reactDark]) {
    expect(reference.nodes.find((item: { testID: string | null }) => item.testID === "main-layout-rail")?.bounds.width).toBe(0);
  }
  for (const [state, edge] of [["base", null], ["detached", "right"], ["bottom", null], ["detached-bottom", "bottom"]] as const) {
    const app = await open(state);
    const workspace = app.layout(row);
    const controls = app.layout(rail);
    if (!workspace) throw new Error(`Missing workspace row in ${state}`);
    if (edge === null) {
      expect(controls).toBe(null);
      expect(workspace).toEqual(app.layout("id:main-layout-workspace"));
    } else {
      if (!controls) throw new Error(`Missing rail in ${state}`);
      if (edge === "bottom") expect(controls.y).toBe(workspace.y + workspace.height);
      else expect(controls.x).toBe(workspace.x + workspace.width);
    }
  }
});

test("an open page hides chat and registers a close target at workspace priority", async () => {
  const app = await open("usage");
  expect(probeCount(app, "main-layout:covered:true")).toBe(1);
  expect(probeCount(app, "main-layout:close-target:1")).toBe(1);
  expect(app.shows(chat)).toBe(false);
  expect(app.shows("id:main-layout-usage")).toBe(true);
  const close = "id:main-layout-close-tab";
  expect(app.accessibility(close)).toMatchObject({ role: "button", name: "Close tab" });
  await app.press(close);
  expect(probeCount(app, 'main-layout:closed:["usage"]')).toBe(1);
  expect(probeCount(app, "main-layout:covered:false")).toBe(1);
  expect(app.shows(chat)).toBe(true);
  expect(app.shows("id:main-layout-usage")).toBe(false);
  await app.press(close);
  expect(probeCount(app, "main-layout:closed:[]")).toBe(0);
});

test("switching sessions or opening a draft uncovers the chat", async () => {
  for (const control of ["select-session", "open-draft"]) {
    const app = await open("archive");
    expect(probeCount(app, "main-layout:covered:true")).toBe(1);
    await app.press(`id:main-layout-${control}`);
    expect(probeCount(app, 'main-layout:closed:["archive"]')).toBe(1);
    expect(app.shows(chat)).toBe(true);
  }
});

test("an unloaded guest cannot cover the chat and its selection is cleared", async () => {
  const app = await open("missing-guest");
  expect(probeCount(app, "main-layout:guest-cleared:uninstalled")).toBe(1);
  expect(probeCount(app, "main-layout:covered:true")).toBe(0);
  expect(app.shows(chat)).toBe(true);
  expect(app.count("id:main-layout-guest")).toBe(0);
});
