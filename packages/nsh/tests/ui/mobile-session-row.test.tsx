import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { mobileSessionRowStates } from "../../src/ui/mobile-session-row.states";
import reactDark from "../../units/mobile-session-row/react.dark.layout.json";
import reactLight from "../../units/mobile-session-row/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "mobile-session-row";

function bounds(app: App, id: string) {
  const box = app.layout(`id:${id}`);
  if (!box) throw new Error(`Missing native node ${id}`);
  return box;
}

describe("MobileSessionRow", () => {
  for (const [scheme, reference] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all ${scheme} rows match the reference`, async () => {
      const app = await openUnit(unit, { colorScheme: scheme });
      for (const { id, swipe } of mobileSessionRowStates) {
        const expected = reference.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`Missing React row ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id: expected?.testID, height: bounds(app, id).height }, { id: expected?.testID, height: expected.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: expected.background });
        if (swipe !== "renaming") {
          const title = reference.nodes.find((node: { testID: string | null }) => node.testID === `${id}-title`);
          if (!title?.text) throw new Error(`Missing React title for ${id}`);
          expect(app.texts()).toContain(title.text);
        }
      }
    });
  }

  test("only a request on a hidden child bubbles to the parent", async () => {
    const app = await openUnit(unit);
    expect(app.shows("id:hidden-permission-request-permission")).toBe(true);
    expect(app.shows("id:hidden-permission-chevron")).toBe(false);
    expect(app.shows("id:visible-child-request-permission")).toBe(false);
    expect(app.shows("id:visible-review-request-permission")).toBe(false);
    expect(app.shows("id:hidden-and-visible-request-permission")).toBe(true);
    expect(app.shows("id:reconnected-request-permission")).toBe(false);
  });

  test("the permission badge selects the requester and tapping the row selects the parent", async () => {
    const app = await openUnit(unit);
    const badge = "id:hidden-permission-request-permission";
    expect(app.accessibility(badge)).toMatchObject({
      role: "button",
      name: "Permission required. Opens the session that asks",
    });
    expect(app.count("id:hidden-permission-content >> id:hidden-permission-request-permission")).toBe(0);
    const directory = "/project/hidden-permission";
    await app.press(badge);
    expect(probeCount(app, `open:hidden-permission-child:${directory}:null`)).toBe(1);
    expect(probeCount(app, `open:hidden-permission-parent:${directory}:null`)).toBe(0);
    expect(probeCount(app, "close:hidden-permission")).toBe(1);
    await app.press("id:hidden-permission-content");
    expect(probeCount(app, `open:hidden-permission-parent:${directory}:null`)).toBe(1);
    expect(probeCount(app, "close:hidden-permission")).toBe(2);
  });

  test("the detailed question button overlays reserved space on the second line", async () => {
    const app = await openUnit(unit);
    const badge = "waiting-page-request-form";
    expect(app.accessibility(`id:${badge}`)).toMatchObject({
      role: "button",
      name: "Pending question. Opens the session that asks",
    });
    expect(app.count(`id:waiting-page-content-select >> id:${badge}`)).toBe(0);
    expect(bounds(app, badge).y).toBeGreaterThan(bounds(app, "waiting-page-title").y);
    await app.press(`id:${badge}`);
    expect(probeCount(app, "open:waiting-page-child:/project/waiting-page:null")).toBe(1);
    expect(probeCount(app, "reveal:page:waiting-page-child")).toBe(1);
    expect(probeCount(app, "close:waiting-page")).toBe(1);
  });

  test("named machines have an accessible icon ahead of the timeline project", async () => {
    const app = await openUnit(unit);
    for (const id of ["named-machine", "machine-project"]) {
      expect(app.shows(`id:${id}-chevron`)).toBe(true);
      expect(app.accessibility(`id:${id}-machine`)).toMatchObject({ role: "image", name: "Machine: Studio" });
      expect(app.count(`id:${id} >> text:Studio`)).toBe(0);
    }
    expect(bounds(app, "machine-project-machine").x).toBeLessThan(bounds(app, "machine-project-project").x);
  });

  test("lead precedes the title, and a hidden current child highlights its ancestor", async () => {
    const app = await openUnit(unit);
    for (const id of ["lead", "lead-detailed"]) {
      expect(app.accessibility(`id:${id}-lead`)?.name).toBe("Lead");
      expect(bounds(app, `${id}-lead`).x).toBeLessThan(bounds(app, `${id}-title`).x);
    }
    const reactTitle = (id: string) => {
      const title = reactLight.nodes.find((node: { testID: string | null }) => node.testID === `${id}-title`);
      if (!title?.text) throw new Error(`Missing React title for ${id}`);
      return title;
    };
    const fill = (id: string) => app.spanStyle(`id:${id}-title >> text:${reactTitle(id).text}`).color;
    const react = (id: string) => reactTitle(id).color;
    expect(react("current-hidden-child")).toBeTruthy();
    expect(fill("current")).toBe(react("current"));
    expect(fill("current-hidden-child")).toBe(react("current-hidden-child"));
    expect(fill("current-hidden-child")).not.toBe(fill("plain"));
    await app.press("id:plain-content");
    expect(fill("current-hidden-child")).not.toBe(fill("plain"));
    expect(fill("lead")).toBe(react("lead"));
    expect(fill("current-hidden-child")).toBe(react("lead"));
  });

  test("the chevron has its own name and toggles the parent without opening it", async () => {
    const app = await openUnit(unit);
    const chevron = "id:collapsed-chevron";
    expect(app.accessibility(chevron)).toMatchObject({ role: "button", expanded: false });
    expect(app.accessibility(chevron)?.name).toBe("Expand subsessions");
    expect(app.enabled(chevron)).toBe(true);
    await app.press(chevron);
    expect(app.accessibility(chevron)?.expanded).toBe(true);
    expect(app.accessibility(chevron)?.name).toBe("Collapse subsessions");
    expect(probeCount(app, "toggle:project:active:collapsed-parent")).toBe(1);
    expect(probeCount(app, "open:collapsed-parent:/project/collapsed:null")).toBe(0);
  });

  test("a remote row opens a menu with disabled actions, but the row itself remains selectable", async () => {
    const app = await openUnit(unit);
    const rename = "id:named-machine-menu-rename";
    await app.rightClick("id:named-machine");
    expect(app.accessibility(rename)).toMatchObject({ role: "menuitem", name: "Rename", disabled: true });
    await expect(app.press(rename)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    expect(probeCount(app, "rename:named-machine")).toBe(0);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(rename));
    await app.press("id:named-machine-content");
    expect(probeCount(app, "open:named-machine-parent:/nodes/f0f00f5875a1/srv/named-machine:null")).toBe(1);
  });

  test("a revealed row closes its actions first and deletion requires confirmation", async () => {
    const app = await openUnit(unit);
    const deleteButton = "id:revealed-action-delete";
    const confirmButton = "id:revealed-action-confirm-delete";
    const firstLabel = app.accessibility(deleteButton)?.name;
    expect(firstLabel).toBe("Delete Fix login");
    await app.press(deleteButton);
    expect(app.accessibility(confirmButton)?.name).toBe("Confirm deleting Fix login");
    expect(app.count(deleteButton)).toBe(0);
    expect(probeCount(app, "arm:revealed")).toBe(1);
    expect(probeCount(app, "delete:revealed-parent")).toBe(0);
    await app.press(confirmButton);
    expect(probeCount(app, "delete:revealed-parent")).toBe(1);
    expect(probeCount(app, "swipe:revealed:false")).toBe(1);

    const tap = await openUnit(unit);
    await tap.press("id:revealed-content");
    expect(probeCount(tap, "swipe:revealed:false")).toBe(1);
    expect(probeCount(tap, "open:revealed-parent:/project/revealed:null")).toBe(0);
  });

  test("rename trims the value on Enter and cancels on Escape", async () => {
    const app = await openUnit(unit);
    const input = "id:renaming-rename-input";
    const ai = "id:renaming-rename-ai";
    expect(app.value(input)).toBe("Fix login");
    expect(app.accessibility(input)?.name).toBe("Save session name");
    expect(app.accessibility(ai)?.name).toBe("Rename with AI");
    expect(app.enabled(ai)).toBe(false);
    await expect(app.press(ai)).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
    await app.clear(input);
    await app.type(input, " New name ");
    await app.submit(input);
    expect(probeCount(app, "title:renaming-parent:New name")).toBe(1);
    expect(app.shows("id:renaming-content")).toBe(true);

    const detailedInput = "id:renaming-detailed-rename-input";
    await app.type(detailedInput, "discard this");
    await app.keyboard.press("escape");
    expect(app.shows(detailedInput)).toBe(false);
    expect(probeCount(app, "title:renaming-detailed-parent:Fix logindiscard this")).toBe(0);
  });

  test("translated labels stay attached to the same controls", async () => {
    const app = await openUnit(unit, {}, { locale: "ar" });
    await app.waitUntil(() => app.accessibility("id:collapsed-chevron")?.name === "توسيع الجلسات الفرعية");
    expect(app.accessibility("id:collapsed-chevron")?.role).toBe("button");
    expect(bounds(app, "narrow-rtl-frame").width).toBe(204);
  });
});
