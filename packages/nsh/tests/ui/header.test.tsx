import { expectReactBox } from "../helpers/react-box";
import { expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { HEADER_SESSION, HEADER_TITLE, headerStates } from "../../src/ui/header.states";
import reactDark from "../../units/header/react.dark.layout.json";
import reactLight from "../../units/header/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const open = () => openUnit("header", {}, { only: "header-base" });

for (const [colorScheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
  test(`header frames match React in ${colorScheme}`, async () => {
    const app = await openUnit("header", { colorScheme });
    for (const { id } of headerStates) {
      const node = reference.nodes.find((entry: { testID: string }) => entry.testID === id);
      expect({ id, found: Boolean(node) }).toEqual({ id, found: true });
      expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
        id, height: node?.bounds.height, fill: node?.background ?? null,
      });
    }
    expect(reference.nodes.some((node: { text?: string }) => node.text === HEADER_TITLE)).toBe(true);
    expect(app.texts()).toContain(HEADER_TITLE);
  });
}

test("back closes the active surface and returns to the session title", async () => {
  const app = await open();
  await app.press("id:header-mode-archive");
  expect(app.texts()).toContain(t("sessions.archivePage.title"));
  expect(app.texts()).not.toContain(HEADER_TITLE);
  expect(app.accessibility("id:header-base-back")).toMatchObject({ role: "button", name: t("header.mainSurface.backToChat") });
  await app.press("id:header-base-back");
  expect(probeCount(app, "header-base:back")).toBe(1);
  expect(app.texts()).toContain(HEADER_TITLE);
});

test("the work toggle changes the setting when it fits and only changes the overlay when it does not", async () => {
  const app = await open();
  const control = "id:header-base-work-status";
  expect(app.accessibility(control)).toMatchObject({ role: "button", name: t("header.workStatusPanel.toggleAria"), pressed: "false" });
  await app.press(control);
  expect(probeCount(app, "header-base:work-enabled:true")).toBe(1);
  expect(app.accessibility(control)?.pressed).toBe("true");
  await app.press("id:header-mode-work-overlay");
  expect(app.accessibility(control)?.pressed).toBe("false");
  await app.press(control);
  expect(probeCount(app, "header-base:work-overlay:true")).toBe(1);
  expect(app.accessibility(control)?.pressed).toBe("true");
  await app.press(control);
  expect(probeCount(app, "header-base:work-overlay:false")).toBe(1);
  expect(probeCount(app, "header-base:work-enabled:false")).toBe(0);
});

test("the rename shortcut focuses the field and save sends the title for the current session", async () => {
  const app = await open();
  await app.keyboard.press("alt+shift+r");
  const field = "id:header-base-rename";
  await app.waitFor(field);
  expect(app.accessibility(field)?.name).toBe(t("sessions.sidebar.session.menu.rename"));
  await app.type(field, " edited");
  await app.keyboard.press("enter");
  await app.waitFor(field, { state: "gone" });
  expect(probeCount(app, `header-base:rename:${HEADER_SESSION}:${HEADER_TITLE} edited`)).toBe(1);
});

test("cancel leaves the session title unchanged and the archive shortcut applies to the same session", async () => {
  const app = await open();
  await app.keyboard.press("alt+shift+r");
  await app.waitFor("id:header-base-rename");
  expect(app.accessibility("id:header-base-rename-cancel")).toMatchObject({ role: "button", name: t("sessions.sidebar.session.rename.cancel") });
  await app.press("id:header-base-rename-cancel");
  expect(app.texts()).toContain(HEADER_TITLE);
  await app.keyboard.press("alt+shift+a");
  expect(probeCount(app, `header-base:archive:${HEADER_SESSION}`)).toBe(1);
});
