import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { SECTIONS_MANAGER_ID } from "../../src/ui/sidebar-sections-manager.states";
import reactDark from "../../units/sidebar-sections-manager/react.dark.layout.json";
import reactLight from "../../units/sidebar-sections-manager/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactTexts } from "../helpers/react-text";

const ID = SECTIONS_MANAGER_ID;
const part = (name: string) => `id:${ID}-${name}`;
const open = (state = "list") => openUnit("sidebar-sections-manager", {}, { state: `sidebar-sections-manager-${state}` });
const probes = (app: Awaited<ReturnType<typeof open>>) => (app.storage().__probe__ ?? "").split("\n");

describe("SidebarSectionsManager", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the default state has React's heights and fills, ${scheme}`, async () => {
      const app = await openUnit("sidebar-sections-manager", { colorScheme: scheme });
      await app.waitUntil(() => app.shows(`id:${ID}`));
      for (const node of react.nodes) {
        if (!node.testID || node.testID === "fixture") continue;
        expectReactBox({ id: node.testID, height: app.layout(`id:${node.testID}`)?.height, fill: app.viewStyle(`id:${node.testID}`)?.backgroundColor ?? null }, {
          id: node.testID, height: node.bounds.height, fill: node.background,
        });
      }
    });
  }

  test("opens beside the sidebar, and under it from the window's left margin where the window has no room beside it", async () => {
    const wide = await open();
    await wide.waitUntil(() => wide.shows(`id:${ID}`));
    expect(wide.layout(`id:${ID}`)?.x).toBe(288);
    const phone = await openUnit("sidebar-sections-manager", { width: 390, height: 844 }, { state: "sidebar-sections-manager-list" });
    await phone.waitUntil(() => phone.shows(`id:${ID}`));
    expect(phone.layout(`id:${ID}`)?.x).toBe(8);
  });

  test("shows React's texts", async () => {
    const app = await openUnit("sidebar-sections-manager");
    await app.waitUntil(() => app.shows(`id:${ID}`));
    expectReactTexts(app, reactLight.nodes);
  });

  test("the panel is a dialog named Sections, and Escape or a press outside closes it", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    expect(app.accessibility(`id:${ID}`)?.label).toBe(t("sessions.sidebar.sections.title"));
    await app.keyboard.press("escape");
    expect(probeCount(app, "close")).toBe(1);
    await app.waitUntil(() => !app.shows(`id:${ID}`));
  });

  test("lists every section in order, hides Pages without pages and Work without work", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    const ids = ["pages", "chats", "pinned", "work", "custom-waiting", "custom-stale", "projects"];
    const ys = ids.map((id) => app.layout(part(`section-${id}`))?.y ?? -1);
    expect(ys.every((y) => y >= 0)).toBe(true);
    expect([...ys].sort((a, b) => a - b)).toEqual(ys);
    const bare = await open("list-no-work");
    await bare.waitUntil(() => bare.shows(`id:${ID}`));
    expect(bare.count(part("section-pages"))).toBe(0);
    expect(bare.count(part("section-work"))).toBe(0);
    expect(bare.count(part("section-pinned-in-work"))).toBe(0);
  });

  test("a section switch is named Show <name> and reports the new visibility once", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    const chats = t("sessions.sidebar.activity.chatsTitle");
    expect(app.accessibility(part("section-chats-show"))?.label).toBe(t("sessions.sidebar.sections.show", { name: chats }));
    await app.press(part("section-chats-show"));
    expect(probeCount(app, "display:showChatsSection:false")).toBe(1);
    await app.press(part("section-custom-stale-show"));
    expect(probeCount(app, "section:custom-stale:hidden:false")).toBe(1);
  });

  test("pinned and work chips toggle 'also in work' and 'also in projects'", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    expect(app.accessibility(part("section-pinned-in-work"))?.pressed).toBe("true");
    await app.press(part("section-pinned-in-work"));
    expect(probeCount(app, "display:pinnedInWork:false")).toBe(1);
    await app.press(part("section-work-in-projects"));
    expect(probeCount(app, "display:keepWorkInPlace:true")).toBe(1);
  });

  test("custom sections edit and delete, pin lists delete, each once", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    await app.press(part("section-custom-waiting-delete"));
    expect(probeCount(app, "section:delete:custom-waiting")).toBe(1);
    await app.press(part("pin-list-pins-later-delete"));
    expect(probeCount(app, "pin-list:delete:pins-later")).toBe(1);
    await app.press(part("section-custom-waiting-edit"));
    expect(probeCount(app, "edit:existing:Waiting on me")).toBe(1);
    await app.waitUntil(() => app.shows(part("editor-title")));
    expect(app.texts()).toContain(t("sessions.sidebar.sections.editTitle"));
  });

  test("New offers the templates and opens the editor on one", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    await app.press(part("new"));
    await app.waitUntil(() => app.shows(part("template-waiting")));
    await app.press(part("template-waiting"));
    expect(probeCount(app, `edit:new:${t("sessions.sidebar.sections.template.waiting")}`)).toBe(1);
    await app.waitUntil(() => app.shows(part("editor-title")));
    expect(app.texts()).toContain(t("sessions.sidebar.sections.newTitle"));
  });

  test("the batch size row is a number field named by its label", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    expect(app.texts()).toContain(t("sessions.sidebar.sections.batchSize"));
    expect(app.shows(part("batch-size"))).toBe(true);
  });

  test("Pages opens the page list, whose switches hide pages and whose back button returns", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    await app.press(part("section-pages-choose-pages"));
    expect(probeCount(app, "pages:open")).toBe(1);
    const pages = await open("pages");
    await pages.waitUntil(() => pages.shows(part("page-archive")));
    expect(pages.accessibility(part("page-archive-show"))?.checked).toBe("false");
    await pages.press(part("page-stats-show"));
    expect(probeCount(pages, "page:stats:hidden:true")).toBe(1);
    await pages.press(part("pages-back"));
    expect(probeCount(pages, "pages:close")).toBe(1);
  });

  test("a new section without conditions cannot be created and says it needs one", async () => {
    const app = await open("editor-new");
    await app.waitUntil(() => app.shows(part("editor-title")));
    expect(app.texts()).toContain(t("sessions.sidebar.sections.needsCondition"));
    expect(app.accessibility(part("submit"))?.disabled).toBe(true);
    expect(app.accessibility(part("submit"))?.label).toBe(t("sessions.sidebar.sections.create"));
    await app.press(part("cancel"));
    expect(probeCount(app, "discard")).toBe(1);
  });

  test("conditions show their values in order, with the match count, and removing one updates the draft", async () => {
    const app = await open("editor-conditions");
    await app.waitUntil(() => app.shows(part("editor-title")));
    const order = ["states", "pins", "projectIds", "text", "activity"];
    expect(order.every((category) => app.shows(part(`condition-${category}`)))).toBe(true);
    expect(app.texts()).toContain(t("sessions.sidebar.sections.matchWorksPlural", { count: 3 }));
    expect(app.texts()).toContain("OpenChamber");
    expect(app.texts()).toContain("release");
    await app.press(part("value-states-running-remove"));
    expect(probes(app).some((line) => line.startsWith("draft:") && line.includes('"states":["needs-answer"]'))).toBe(true);
    await app.press(part("condition-activity-remove"));
    expect(probes(app).some((line) => line.includes('"activity":"any"'))).toBe(true);
    expect(app.count(part("condition-activity"))).toBe(0);
  });

  for (const [pointer, size, platform] of [["fine", 24, "macos"], ["coarse", 36, "ios"]] as const) {
    test(`a value's remove button is ${size} px with a ${pointer} pointer`, async () => {
      const app = await openUnit("sidebar-sections-manager", { platform }, { state: "sidebar-sections-manager-editor-conditions" });
      await app.waitUntil(() => app.shows(part("value-states-running-remove")));
      const box = app.layout(part("value-states-running-remove"));
      expect([box?.width, box?.height]).toEqual([size, size]);
    });
  }

  test("a typed phrase becomes a text condition on Return", async () => {
    const app = await open("editor-new");
    await app.waitUntil(() => app.shows(part("editor-title")));
    await app.press(part("add-condition"));
    await app.waitUntil(() => app.shows(part("category-text")));
    await app.press(part("category-text"));
    await app.waitUntil(() => app.shows(part("phrase-input")));
    await app.type(part("phrase-input"), "deploy\n");
    expect(probes(app).some((line) => line.includes('"text":["deploy"]'))).toBe(true);
    expect(app.shows(part("phrase-deploy"))).toBe(true);
    expect(app.accessibility(part("submit"))?.disabled).toBe(false);
    await app.press(part("submit"));
    expect(probeCount(app, "commit:Custom section")).toBe(1);
  });

  test("a project section lists its projects, a missing one by its folder name, without remove buttons", async () => {
    const app = await open("editor-projects");
    await app.waitUntil(() => app.shows(part("editor-title")));
    expect(app.texts()).toContain("Website");
    expect(app.texts()).toContain("api");
    expect(app.count(part("condition-projectIds-remove"))).toBe(0);
    expect(app.count(part("add-condition"))).toBe(0);
    expect(app.count(part("also-in-projects"))).toBe(0);
    expect(app.texts()).toContain(t("sessions.sidebar.sections.matchProjectsSingle", { count: 1 }));
  });

  test("the editor's switches update the draft", async () => {
    const app = await open("editor-conditions");
    await app.waitUntil(() => app.shows(part("editor-title")));
    await app.press(part("hide-when-empty"));
    expect(probes(app).some((line) => line.includes('"hide":true'))).toBe(true);
    await app.press(part("also-in-projects"));
    expect(probes(app).some((line) => line.includes('"claims":false'))).toBe(true);
  });

  const lastFilter = (app: Awaited<ReturnType<typeof open>>) => {
    const line = probes(app).filter((entry) => entry.startsWith("draft:")).at(-1);
    return line ? JSON.parse(line.slice("draft:".length)).filter : null;
  };

  test("a press on a condition's label excludes it and back, and the excluded value stays listed as Not", async () => {
    const app = await open("editor-conditions");
    await app.waitUntil(() => app.shows(part("editor-title")));
    const label = part("value-states-running-exclude");
    expect(app.accessibility(label)?.label).toBe(t("sessions.sidebar.sections.excludeCondition", { name: t("sessions.sidebar.sections.state.running") }));
    expect(app.accessibility(label)?.pressed).toBe("false");
    await app.press(label);
    expect(lastFilter(app)?.states).toEqual(["needs-answer"]);
    expect(lastFilter(app)?.exclude.states).toEqual(["running"]);
    expect(app.accessibility(label)?.pressed).toBe("true");
    expect(app.texts()).toContain(t("sessions.sidebar.sections.conditionNot"));
    await app.press(label);
    expect(lastFilter(app)?.states).toEqual(["needs-answer", "running"]);
    expect(lastFilter(app)?.exclude.states).toEqual([]);
  });

  test("removing an excluded value and clearing its condition drop it from the filter", async () => {
    const app = await open("editor-conditions");
    await app.waitUntil(() => app.shows(part("editor-title")));
    await app.press(part("value-states-running-exclude"));
    await app.press(part("value-states-running-remove"));
    expect(lastFilter(app)?.states).toEqual(["needs-answer"]);
    expect(lastFilter(app)?.exclude.states).toEqual([]);
    await app.press(part("phrase-release-exclude"));
    expect(lastFilter(app)?.text).toEqual([]);
    expect(lastFilter(app)?.exclude.text).toEqual(["release"]);
    await app.press(part("condition-text-remove"));
    expect(lastFilter(app)?.exclude.text).toEqual([]);
    expect(app.count(part("condition-text"))).toBe(0);
    await app.press(part("value-activity-week-exclude"));
    expect(lastFilter(app)?.activity).toBe("any");
    expect(lastFilter(app)?.exclude.activity).toBe("week");
  });

  test("a section with only excluded conditions can be saved, and a project section offers no exclusion", async () => {
    const app = await open("editor-new");
    await app.waitUntil(() => app.shows(part("editor-title")));
    await app.press(part("add-condition"));
    await app.waitUntil(() => app.shows(part("category-text")));
    await app.press(part("category-text"));
    await app.waitUntil(() => app.shows(part("phrase-input")));
    await app.type(part("phrase-input"), "deploy\n");
    await app.press(part("phrase-deploy-exclude"));
    expect(app.accessibility(part("submit"))?.disabled).toBe(false);
    await app.press(part("submit"));
    expect(probeCount(app, "commit:Custom section")).toBe(1);
    expect(lastFilter(app)?.exclude.text).toEqual(["deploy"]);
    const projects = await open("editor-projects");
    await projects.waitUntil(() => projects.shows(part("editor-title")));
    expect(projects.count(part("value-projectIds-p-website-exclude"))).toBe(0);
  });

  test("adding values keeps the menu open and the conditions in the order they were added", async () => {
    const app = await open();
    await app.waitUntil(() => app.shows(`id:${ID}`));
    await app.press(part("new"));
    await app.waitUntil(() => app.shows(part("template-waiting")));
    await app.press(part("template-waiting"));
    await app.waitUntil(() => app.shows(part("add-states")));
    await app.press(part("add-states"));
    await app.waitUntil(() => app.shows(part("option-states-running")));
    await app.press(part("option-states-running"));
    expect(app.shows(part("option-states-failed"))).toBe(true);
    await app.press(part("option-states-failed"));
    expect(lastFilter(app)?.states).toEqual(["needs-answer", "unread", "running", "failed"]);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows(part("option-states-failed")));
    await app.press(part("add-condition"));
    await app.waitUntil(() => app.shows(part("category-text")));
    await app.press(part("category-text"));
    await app.waitUntil(() => app.shows(part("phrase-input")));
    await app.type(part("phrase-input"), "deploy\n");
    await app.press(part("phrase-deploy-exclude"));
    const top = (category: string) => app.layout(part(`condition-${category}`))?.y ?? -1;
    expect(top("states")).toBeGreaterThan(0);
    expect(top("text")).toBeGreaterThan(top("states"));
  });

  test("a press on a switch's text turns it and gives it the keyboard focus, so Space turns it back", async () => {
    const app = await open("editor-conditions");
    await app.waitUntil(() => app.shows(part("editor-title")));
    for (const name of ["hide-when-empty", "also-in-projects"]) {
      const checked = () => app.accessibility(part(name))?.checked;
      const before = checked();
      await app.press(part(`${name}-label`));
      expect(checked()).not.toBe(before);
      await app.keyboard.press("space");
      expect(checked()).toBe(before);
    }
  });
});
