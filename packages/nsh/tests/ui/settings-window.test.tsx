import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import reactDark from "../../units/settings-window/react.dark.layout.json";
import reactLight from "../../units/settings-window/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "settings-window";
const dialog = "id:settings-window-dialog";

for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`the open modal matches the React layout in ${scheme}`, async () => {
    const app = await openUnit(unit, { colorScheme: scheme });
    const react = reference.nodes.find((node: { testID: string | null }) => node.testID === unit);
    const native = app.layout(`id:${unit}`);
    if (!react || !native) throw new Error("Expected the settings popup in both fixtures");
    expectReactBox({ id: react?.testID, height: native.height }, { id: react?.testID, height: react.bounds.height });
    expect(native.width).toBe(react.bounds.width);
    expectReactBox({ id: unit, fill: app.viewStyle(`id:${unit}`)?.backgroundColor ?? null }, { id: unit, fill: react.background });
    expect(app.accessibility(dialog)).toMatchObject({ role: "dialog", description: "OpenChamber settings window." });
  });
}

test("the open settings window registers a covering close target and releases it on closure", async () => {
  const app = await openUnit(unit);
  expect(probeCount(app, "register:1:true")).toBe(1);
  await app.keyboard.press("mod+w");
  expect(probeCount(app, "open:false")).toBe(1);
  expect(app.shows(dialog)).toBe(false);
  expect(probeCount(app, "release:1")).toBe(1);
  await app.keyboard.press("mod+w");
  expect(probeCount(app, "page-close-target")).toBe(1);
  expect(probeCount(app, "open:false")).toBe(1);
});

test("a window that never opened registers no close target", async () => {
  const app = await openUnit(`${unit}-closed`);
  expect(app.shows(dialog)).toBe(false);
  expect(probeCount(app, "register:1:true")).toBe(0);
  await app.keyboard.press("mod+w");
  expect(probeCount(app, "page-close-target")).toBe(1);
});

test("close cleans up a one-shot overlay host before reopening", async () => {
  const app = await openUnit(`${unit}-overlay`);
  expect(app.shows("id:settings-overlay-host")).toBe(true);
  expect(app.shows(dialog)).toBe(true);
  await app.keyboard.press("escape");
  await app.waitUntil(() => probeCount(app, "clear-overlay") === 1);
  expect(app.shows("id:settings-overlay-host")).toBe(false);
  await app.press("id:open-settings");
  expect(app.shows(dialog)).toBe(true);
  expect(app.shows("id:settings-overlay-host")).toBe(false);
});

test("Escape closes Settings after changing pages", async () => {
  const app = await openUnit(unit, {}, { appearance: "true" });
  await app.press("id:settings-nav-appearance >> text:Appearance");
  await app.waitUntil(() => app.accessibility("id:settings-nav-appearance")?.selected === true);
  expect(probeCount(app, "page:appearance")).toBe(1);
  await app.waitFor("text:Interface font size");
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows(dialog));
  expect(probeCount(app, "open:false")).toBe(1);
});

test("Escape closes a question the app asked over Settings before Settings itself", async () => {
  const app = await openUnit(unit, {}, { question: "true" });
  await app.keyboard.press("mod+j");
  await app.waitFor("id:app-question");
  await app.keyboard.press("escape");
  await app.waitFor("id:app-question", { state: "gone" });
  expect(app.shows(dialog)).toBe(true);
  expect(probeCount(app, "open:false")).toBe(0);
  await app.keyboard.press("escape");
  await app.waitUntil(() => !app.shows(dialog));
  expect(probeCount(app, "open:false")).toBe(1);
});

test("page navigation keeps focus on the clicked row when its selected state changes", async () => {
  const app = await openUnit(unit, {}, { appearance: "true" });
  await app.press("id:settings-nav-appearance >> text:Appearance");
  await app.waitUntil(() => app.accessibility("id:settings-nav-appearance")?.selected === true);
  await app.keyboard.press("shift+tab");
  await app.keyboard.press("enter");
  await app.waitUntil(() => app.accessibility("id:settings-nav-general")?.selected === true);
  expect(probeCount(app, "page:general")).toBe(1);
});

test("opening the font list with the mouse takes the keyboard from the search field", async () => {
  const app = await openUnit(unit, {}, { appearance: "true" });
  await app.press("id:settings-nav-appearance >> text:Appearance");
  await app.waitFor("text:Interface font size");
  await app.type("id:settings-search", "a");
  await app.keyboard.press("p");
  expect(app.value("id:settings-search")).toBe("ap");
  await app.press("label:Select interface font");
  await app.keyboard.press("p");
  expect(app.value("id:settings-search")).toBe("ap");
});

test("the close button and a backdrop press each close the modal once", async () => {
  const button = await openUnit(unit);
  expect(button.accessibility("id:settings-close")).toMatchObject({ role: "button", name: "Close settings", disabled: false });
  await button.press("id:settings-close");
  expect(probeCount(button, "open:false")).toBe(1);
  expect(button.shows(dialog)).toBe(false);

  const backdrop = await openUnit(unit);
  await backdrop.press("id:settings-window-backdrop", { position: { x: 3, y: 3 } });
  expect(probeCount(backdrop, "open:false")).toBe(1);
  expect(backdrop.shows(dialog)).toBe(false);
});

test("a window that opens with the app shows at once with its page in it", async () => {
  const app = await openUnit(unit, {}, { appearance: "true" });
  await app.waitFor("id:settings-nav-appearance");
  expect(app.shows("text:OpenChamber Tools")).toBe(true);
  expect(app.viewStyle(`id:${unit}`)?.opacity ?? 1).toBe(1);
});
