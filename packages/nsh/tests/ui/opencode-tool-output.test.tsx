import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { literal } from "../helpers/selector";
import type { App } from "nsh/test";

import { opencodeToolOutputStates } from "../../src/ui/opencode-tool-output.states";
import reactDark from "../../units/opencode-tool-output/react.dark.layout.json";
import reactLight from "../../units/opencode-tool-output/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const unit = "opencode-tool-output";
const rawLabel = "Show the raw answer";
const rename = opencodeToolOutputStates[0];
const id = (name: string) => `id:${unit}-${name}`;
const textIn = (app: App, state: string, text: string) => app.count(`${id(state)} >> text:${literal(text)}`) > 0;
const viewport = { height: 3600 };

type ReferenceNode = {
  testID: string | null;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

describe("OpencodeToolOutput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`all states are measured against React in ${scheme}`, async () => {
      const app = await openUnit(unit, { ...viewport, colorScheme: scheme });
      const required = opencodeToolOutputStates.flatMap(({ id, raw }) => [id, `${id}-frame`, ...(raw ? [`${id}-raw`] : [])]);
      const nodes: ReferenceNode[] = react.nodes;
      const measured = nodes.filter((node) => node.testID?.startsWith(`${unit}-`));
      const measuredIDs = new Set(measured.map((node) => node.testID));
      for (const id of required) expect(measuredIDs.has(id) ? id : null).toBe(id);
      for (const expected of measured) {
        const selector = `id:${expected.testID}`;
        expect(app.count(selector)).toBe(1);
        expectReactBox({
          id: expected.testID, height: app.layout(selector)?.height, fill: app.viewStyle(selector)?.backgroundColor ?? null,
        }, { id: expected.testID, height: expected.bounds.height, fill: expected.background });
      }
    });
  }

  test("shows React's text, including adjacent text from a single measured box", async () => {
    const app = await openUnit(unit, viewport);
    const compact = (text: string) => text.replace(/\s+/g, "");
    const actual = compact(app.texts().join(""));
    const nodes: ReferenceNode[] = reactLight.nodes;
    const texts = nodes.flatMap((node) => node.text ? [node.text] : []);
    expect(texts).toContain(rawLabel);
    for (const text of texts) expect(actual).toContain(compact(text));
  });

  test("shows values from the parsed result and each list's actual rows", async () => {
    const app = await openUnit(unit, viewport);
    for (const [state, texts] of [
      ["rename", ["Voice models"]],
      ["rtl", ["/مشاريع/واجهة-المحادثة"]],
      ["worktree-remove-row-0", ["old-branch", "C:\\repo\\old-branch\\"]],
      ["worktrees-row-0", ["repo", "Project folder"]],
      ["worktrees-row-1", ["sidebar-rows", "/repo-worktrees/sidebar-rows"]],
      ["models-row-0", ["DeepSeek V4.1 Flash", "OpenCode Go"]],
      ["models", ["10 more"]],
      ["models-last-page-row-0", ["local-1", "local"]],
      ["mcp-row-0", ["Guides", "catalog"]],
      ["mcp-content", ["Binary content · image/png", "Binary content · application/octet-stream"]],
      ["schedule", ["A Code Mode check", "test -f ci.done", "Next check", "Ends", "Runs left", "0"]],
      ["schedule-resumed", ["Next run"]],
      ["automation", ["On github push", "return null", "Next run", "Ends"]],
      ["automation-subagent", ["A new reviewer subagent"]],
      ["automation-session", ["ses_ci", "Finished"]],
      ["automation-shell", ["bun run check:changed -- --fast"]],
      ["automation-list-row-0", ["CI"]],
      ["automation-list-row-2", ["git status"]],
      ["artifact-row-1", ["notes.md"]],
    ] as const) {
      for (const text of texts) expect({ state, text, shown: textIn(app, state, text) }).toEqual({ state, text, shown: true });
    }
    for (const state of ["worktrees-empty", "models-empty", "mcp-empty", "schedule-list-empty", "automation-list-empty", "artifact-empty"]) {
      expect(textIn(app, state, "Nothing here")).toBe(true);
    }
    for (const [state, text] of [
      ["schedule-paused", "Next run"], ["automation-shell", "Next run"], ["schedule-invalid-dates", "Ends"],
      ["schedule-invalid-dates", "Next run"], ["mcp-resources", "Templates"], ["mcp-templates", "Resources"],
      ["automation-subagent", "ses_ignored"],
    ]) expect(textIn(app, state, text)).toBe(false);
  });

  test("forwards the supplied raw button once, without making bare output focusable", async () => {
    const app = await openUnit(unit, viewport);
    for (const { id, raw } of opencodeToolOutputStates) {
      const selector = `id:${id}-raw`;
      expect(app.count(selector)).toBe(raw ? 1 : 0);
      if (raw) {
        expect(app.accessibility(selector)).toMatchObject({ role: "button", name: rawLabel });
        expect(app.enabled(selector)).toBe(true);
      }
    }
    await app.press(id("rename-raw"));
    expect(app.texts()).toContain(rename.output);
    expect(probeCount(app, `${rename.id}:show:${rename.output}`)).toBe(1);
    expect(app.accessibility(id("rename-raw"))?.name).toBe("Show the summary");
  });

  test("Tab reaches the raw button, Enter shows its answer, and Space hides it without another Tab", async () => {
    const app = await openUnit(unit);
    const label = `${id("rename-raw")} >> text:${rawLabel}`;
    const resting = app.spanStyle(label).color;
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    expect(app.spanStyle(label).color).not.toBe(resting);
    await app.keyboard.press("enter");
    expect(app.count(id("rename-answer"))).toBe(1);
    await app.keyboard.press("space");
    expect(app.count(id("rename-answer"))).toBe(0);
    expect(probeCount(app, `${rename.id}:show:${rename.output}`)).toBe(1);
    expect(probeCount(app, `${rename.id}:hide:${rename.output}`)).toBe(1);
  });

  test("hover highlights the supplied raw button without firing it", async () => {
    const app = await openUnit(unit);
    const label = `${id("rename-raw")} >> text:${rawLabel}`;
    const resting = app.spanStyle(label).color;
    await app.hover(id("rename-raw"));
    expect(app.spanStyle(label).color).not.toBe(resting);
    expect(probeCount(app, `${rename.id}:show:${rename.output}`)).toBe(0);
  });

  test("artifact headings are named, enabled links", async () => {
    const app = await openUnit(unit, viewport);
    for (const [state, name] of [
      ["artifact-create", "Release notes draft Pages"], ["artifact-update", "Updated notes"], ["artifact-empty", "Empty artifact Pages"],
    ]) {
      const link = `${id(state)} >> role:link`;
      expect(app.accessibility(link)).toMatchObject({ role: "link", name });
      expect(app.enabled(link)).toBe(true);
    }
  });

  test("Tab reaches the artifact link; only Enter and a pointer press open its exact address", async () => {
    const app = await openUnit(unit, viewport);
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.openedUrls()).toEqual([]);
    expect(app.count(id("rename-answer"))).toBe(0);
    await app.keyboard.press("enter");
    expect(app.openedUrls()).toEqual(["https://pages.example.com/a/1"]);
    await app.press(`${id("artifact-create")} >> role:link`);
    expect(app.openedUrls()).toEqual(["https://pages.example.com/a/1", "https://pages.example.com/a/1"]);
  });

  test("switching the fixture locale translates the live tool result", async () => {
    const app = await openUnit(unit);
    expect(textIn(app, "rename", "Title")).toBe(true);
    expect(app.accessibility(id("language"))).toMatchObject({ role: "button", name: "Ukrainian" });
    expect(app.enabled(id("language"))).toBe(true);
    await app.press(id("language"));
    await app.waitUntil(() => textIn(app, "rename", "Назва"));
    expect(textIn(app, "rename", "Title")).toBe(false);
    expect(textIn(app, "rename", "Voice models")).toBe(true);
  });
});
