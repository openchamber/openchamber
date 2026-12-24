import { describe, expect, test } from "nsh/test";
import { literal } from "../helpers/selector";
import type { App } from "nsh/test";

import type { SkillsInstallRequest } from "@/lib/api/skills-catalog";

import { INSTALL_SKILL_FRAME, INSTALL_SKILL_UNIT, installSkillState } from "../../src/ui/install-skill-dialog.states";
import reactDark from "../../units/install-skill-dialog/react.dark.layout.json";
import reactLight from "../../units/install-skill-dialog/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { matchesReactColor } from "../helpers/react-box";
import { expectHeightsAndFills } from "../helpers/reference-a";
import type { ReferenceNode } from "../helpers/reference-a";

type InstallSkillReference = { nodes: (ReferenceNode & { text?: string | null })[] };

const dialog = INSTALL_SKILL_UNIT;
const part = (name: string) => `${dialog}-${name}`;
const id = (name: string) => `id:${part(name)}`;
const open = (state?: string) => {
  const unit = state ? part(state) : dialog;
  return openUnit(unit, { ...INSTALL_SKILL_FRAME, width: installSkillState(unit).width });
};

const install = (change: Partial<SkillsInstallRequest> = {}, directory: string | null = null) =>
  `install:${JSON.stringify([{
    source: "https://github.com/anthropics/skills",
    subpath: "skills",
    sourceId: "anthropics/skills",
    gitIdentityId: "catalog-identity",
    scope: "user",
    targetSource: "opencode",
    selections: [{ skillDir: "skills/pdf" }],
    conflictPolicy: "prompt",
    ...change,
  }, { directory }])}`;
const reload = (source: string) => `load:${JSON.stringify([source, { refresh: true }])}`;

async function choose(app: App, select: string, value: string) {
  await app.press(id(select));
  await app.waitFor(id(`${select}-item-${value}`));
  await app.press(id(`${select}-item-${value}`));
}

function expectControl(app: App, control: string, role: string, name: string, disabled = false) {
  expect(app.accessibility(id(control))).toMatchObject({ role, name, disabled });
}

async function expectDisabled(app: App, control: string) {
  expect(app.enabled(id(control))).toBe(false);
  await expect(app.press(id(control))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
}

describe("InstallSkillDialog", () => {
  for (const [colorScheme, dump] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the dialog has React's boxes and fills (${colorScheme})`, async () => {
      const app = await openUnit(dialog, { ...INSTALL_SKILL_FRAME, colorScheme });
      const reference: InstallSkillReference = dump;
      const ids = [dialog, ...["title", "description", "warnings", "destination", "cancel", "install", "close", "backdrop"].map(part)];
      for (const testID of ids) expect(reference.nodes.some((node) => node.testID === testID)).toBe(true);
      // The dialog moves the focus just after it opens, and React's reference shows the focused control.
      const focused = reference.nodes.find((node) => node.testID === part("destination"))?.background;
      await app.waitUntil(() => matchesReactColor(app.viewStyle(`id:${part("destination")}`)?.backgroundColor, focused));
      expectHeightsAndFills(app, reference, ids);
      const texts = app.texts().join(" ").replace(/\s+/g, " ");
      for (const name of ["title", "description", "warnings", "destination", "cancel", "install"]) {
        const text = reference.nodes.find((node) => node.testID === part(name))?.text;
        if (text) expect(texts).toContain(text);
      }
    });
  }

  test("the dialog is named and described, with the skill name in semibold and joined warnings", async () => {
    const app = await open();
    expect(app.accessibility("role:dialog")).toMatchObject({
      name: "Install skill",
      description: "Install pdf into one of four target locations.",
    });
    expect(app.spanStyle(`${id("description")} >> text:pdf`).fontWeight).toBe(600);
    expect(app.texts()).toContain("Runs Python scripts · Needs network access");
    expectControl(app, "destination", "combobox", "User / OpenCode");
    expectControl(app, "cancel", "button", "Cancel");
    expectControl(app, "install", "button", "Install");
    expectControl(app, "close", "button", "Close");
  });

  for (const state of ["closed", "empty"]) {
    test(`${state} renders no dialog`, async () => {
      const app = await open(state);
      expect(app.layout(id("frame"))?.height).toBe(INSTALL_SKILL_FRAME.height);
      expect(app.shows("role:dialog")).toBe(false);
      expect(app.shows(id("backdrop"))).toBe(false);
    });
  }

  test("the narrow frame keeps the long description in the dialog; RTL translates the dialog and its close control", async () => {
    const narrow = await open("narrow");
    expect(narrow.layout(`id:${dialog}`)?.width).toBeLessThan(320);
    expect(narrow.accessibility("role:dialog")?.description).toContain("Review a long document with tables, diagrams and references");
    expect(narrow.shows(id("warnings"))).toBe(false);
    const rtl = await open("rtl");
    await rtl.waitFor(id("close"));
    expect(rtl.accessibility("role:dialog")?.name).toBe("تثبيت مهارة");
    expectControl(rtl, "install", "button", "تثبيت");
    expectControl(rtl, "close", "button", "إغلاق");
    expect(rtl.layout(id("close"))?.x).toBeLessThan(rtl.layout(id("title"))?.x ?? 0);
  });

  test("Install sends the catalog identity and selection, closes once and refreshes the source", async () => {
    const app = await open();
    await app.press(id("install"));
    await app.waitUntil(() => probeCount(app, reload("anthropics/skills")) === 1);
    expect(probeCount(app, install())).toBe(1);
    expect(probeCount(app, "open:false")).toBe(1);
    await app.waitFor("text:Skill installed successfully");
  });

  test("a batch sends selections in order and refreshes each distinct source once", async () => {
    const app = await open("batch");
    expect(app.accessibility("role:dialog")).toMatchObject({ name: "Install from Git repository", description: "Selected: 3 / 3" });
    expect(app.shows(id("warnings"))).toBe(false);
    await choose(app, "destination", "user-agents");
    expectControl(app, "destination", "combobox", "User / agents");
    await app.press(id("install"));
    await app.waitUntil(() => probeCount(app, reload("team/skills")) === 1);
    expect(probeCount(app, reload("anthropics/skills"))).toBe(1);
    expect(probeCount(app, install({
      targetSource: "agents",
      selections: [{ skillDir: "skills/pdf" }, { skillDir: "skills/docx" }, { skillDir: "skills/review" }],
    }))).toBe(1);
  });

  test("the actual project choice wins over the active project and uses the path when there is no label", async () => {
    const app = await open("active-project");
    await choose(app, "destination", "project-agents");
    expectControl(app, "project", "combobox", "/Users/dev/docs");
    await app.press(id("project"));
    await app.waitFor(id("project-item-proj-app"));
    expect(app.accessibility("role:option[app]")).toMatchObject({ role: "option", name: "app", disabled: false, selected: false });
    expect(app.accessibility(`role:option[${literal("/Users/dev/docs")}]`)?.selected).toBe(true);
    await app.press(id("project-item-proj-app"));
    expectControl(app, "project", "combobox", "app");
    await app.press(id("install"));
    await app.waitUntil(() => probeCount(app, install({ scope: "project", targetSource: "agents" }, "/Users/dev/app")) === 1);
  });

  test("the sole project replaces a stale active project, can be used, and cannot be changed", async () => {
    const app = await open("one-project");
    await choose(app, "destination", "project-opencode");
    expectControl(app, "project", "combobox", "/Users/dev/docs", true);
    await expectDisabled(app, "project");
    await app.press(id("install"));
    await app.waitUntil(() => probeCount(app, install({ scope: "project" }, "/Users/dev/docs")) === 1);
  });

  test("an empty project list shows its message and disables installation", async () => {
    const app = await open("no-projects");
    await choose(app, "destination", "project-opencode");
    expect(app.texts()).toContain("No projects available");
    expect(app.shows(id("project"))).toBe(false);
    expectControl(app, "install", "button", "Install", true);
    await expectDisabled(app, "install");
    expect(probeCount(app, install({ scope: "project" }))).toBe(0);
  });

  test("the settings checkout replaces the project picker and overrides the install directory", async () => {
    const app = await open("checkout");
    await choose(app, "destination", "project-opencode");
    expect(app.shows(id("project-field"))).toBe(false);
    await app.press(id("install"));
    await app.waitUntil(() => probeCount(app, install({ scope: "project" }, "/work/checkout")) === 1);
  });

  for (const state of ["no-checkout", "null-checkout"]) {
    test(`${state} hides the picker and blocks project installs without blocking user installs`, async () => {
      const app = await open(state);
      await choose(app, "destination", "project-agents");
      expect(app.shows(id("project-field"))).toBe(false);
      await expectDisabled(app, "install");
      expect(probeCount(app, install({ scope: "project", targetSource: "agents" }))).toBe(0);
      await choose(app, "destination", "user-opencode");
      await app.press(id("install"));
      await app.waitUntil(() => probeCount(app, install()) === 1);
    });
  }

  for (const [state, label] of [["blocked", "Install"], ["installing", "Installing..."]] as const) {
    test(`${state} disables Install and leaves Cancel enabled`, async () => {
      const app = await open(state);
      expectControl(app, "install", "button", label, true);
      await expectDisabled(app, "install");
      expectControl(app, "cancel", "button", "Cancel");
      expect(probeCount(app, install())).toBe(0);
    });
  }

  test("Destination has the focus as the dialog opens; arrows choose, and Escape returns focus to the trigger without a change", async () => {
    const app = await open();
    await app.keyboard.press("arrowdown");
    await app.waitFor(id("destination-item-project-opencode"));
    const first = app.accessibility("role:option[User / OpenCode Global OpenCode config location]");
    expect(first).toMatchObject({ role: "option", disabled: false, selected: true });
    await app.keyboard.press("escape");
    expect(app.accessibility(id("destination"))?.expanded).toBe(false);
    expect(probeCount(app, "open:false")).toBe(0);
    await app.keyboard.press("enter");
    await app.waitFor(id("destination-item-project-opencode"));
    await app.keyboard.press("arrowdown");
    await app.keyboard.press("enter");
    expectControl(app, "destination", "combobox", "Project / OpenCode");
    expectControl(app, "project", "combobox", "app");
  });

  test("Tab skips the disabled install button and Space activates the close button", async () => {
    const app = await open("installing");
    for (let tab = 0; tab < 2; tab += 1) await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "open:false")).toBe(1);
    expect(probeCount(app, install())).toBe(0);
  });

  test("Cancel follows Destination in the tab order and Space activates it", async () => {
    const app = await open();
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(probeCount(app, "open:false")).toBe(1);
    expect(probeCount(app, install())).toBe(0);
  });

  for (const dismiss of ["cancel", "close", "escape", "backdrop"]) {
    test(`${dismiss} dismisses the dialog once`, async () => {
      const app = await open();
      if (dismiss === "escape") await app.keyboard.press("escape");
      else if (dismiss === "backdrop") await app.press(id("backdrop"), { position: { x: 8, y: 8 } });
      else await app.press(id(dismiss));
      await app.waitUntil(() => !app.shows(`id:${dialog}`));
      expect(probeCount(app, "open:false")).toBe(1);
      expect(probeCount(app, install())).toBe(0);
    });
  }

  for (const [state, message] of [
    ["auth", "Authentication required"],
    ["auth-message", "SSH key expired"],
    ["failed", "Failed to install skill"],
    ["failed-message", "Repository unreachable"],
    ["skipped", "Some skills weren't installed: pdf (already installed)"],
  ] as const) {
    test(`${state} reports its result and only a successful response closes and reloads`, async () => {
      const app = await open(state);
      await app.press(id("install"));
      await app.waitFor(`text:${message}`);
      expect(probeCount(app, install())).toBe(1);
      expect(probeCount(app, "open:false")).toBe(state === "skipped" ? 1 : 0);
      expect(probeCount(app, reload("anthropics/skills"))).toBe(state === "skipped" ? 1 : 0);
    });
  }

  test("confirming the conflict retries the original destination and passes the per-skill decision", async () => {
    const app = await open("conflicts");
    await choose(app, "destination", "project-opencode");
    await app.press(id("install"));
    await app.waitFor("role:dialog[Skills already exist]");
    expect(probeCount(app, install({ scope: "project" }, "/Users/dev/app"))).toBe(1);
    expect(probeCount(app, "open:false")).toBe(0);
    await app.press("role:button[Overwrite all]");
    await app.press("role:button[Continue]");
    await app.waitUntil(() => probeCount(app, reload("anthropics/skills")) === 1);
    expect(probeCount(app, install({ scope: "project", conflictDecisions: { pdf: "overwrite" } }, "/Users/dev/app"))).toBe(1);
    expect(probeCount(app, "open:false")).toBe(1);
  });
});
