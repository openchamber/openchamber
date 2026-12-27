import { expectReactText } from "../helpers/react-text";
import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { knowledgeProject, knowledgeTodos, nextNote, peerNote } from "../../src/ui/project-notes-todo-panel.states";
import reactDark from "../../units/project-notes-todo-panel/react.dark.layout.json";
import reactLight from "../../units/project-notes-todo-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const idFor = (state: string) => `project-notes-todo-panel-${state}`;
const part = (state: string, name: string) => `id:${idFor(state)}-${name}`;
const open = (state: string) => openUnit("project-notes-todo-panel", {}, { state: idFor(state) });

describe("ProjectNotesTodoPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`the panel and search button match React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("project-notes-todo-panel", { colorScheme: scheme });
      for (const id of [idFor("base"), `${idFor("base")}-search`]) {
        const node = react.nodes.find((item: { testID: string | null }) => item.testID === id);
        expect(node).toBeDefined();
        if (!node) continue;
        expectReactBox({ id: id, height: app.layout(`id:${id}`)?.height }, { id: id, height: node.bounds.height });
        expectReactBox({ id, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, fill: node.background });
      }
      for (const item of react.nodes) if (item.text) expectReactText(app.texts(), item.text);
    });
  }

  test("the visible panel observes its own project; hidden panels and no-project panels do not", async () => {
    expect(probeCount(await open("base"), `observe:${knowledgeProject.path}`)).toBe(1);
    expect(probeCount(await open("hidden"), `observe:${knowledgeProject.path}`)).toBe(0);
    expect((await open("no-project")).texts()).toContain(t("rightSidebar.contextNotesTodo.empty.selectProject"));
  });

  test("visibility stops observation and showing the same project starts a new observation", async () => {
    const app = await open("base");
    await app.press(part("base", "visibility"));
    expect(probeCount(app, `unobserve:${knowledgeProject.path}`)).toBe(1);
    await app.press(part("base", "visibility"));
    expect(probeCount(app, `observe:${knowledgeProject.path}`)).toBe(2);
  });

  test("the panel adopts peer edits and new notes without remounting", async () => {
    const app = await open("base");
    expect(app.texts()).toContain(peerNote.body);
    await app.press(part("base", "peer"));
    expect(app.texts()).toContain("Peer edit");
    expect(app.texts()).toContain(nextNote.body);
    expect(app.texts()).not.toContain(peerNote.body);
    expect(probeCount(app, `observe:${knowledgeProject.path}`)).toBe(1);
  });

  test("failed refresh keeps the last good snapshot", async () => {
    const app = await open("stale-error");
    expect(app.texts()).toContain(peerNote.body);
  });

  test("search filters the list; closing clears the query", async () => {
    const app = await open("base");
    const control = part("base", "search");
    const label = t("rightSidebar.contextNotesTodo.search.placeholderInProject", { project: "fixture" });
    expect(app.accessibility(control)?.name).toBe(label);
    await app.press(control);
    expect(app.accessibility(control)?.pressed).toBe("true");
    await app.type(part("base", "search-field-input"), "Release");
    expect(app.texts()).toContain("Release checklist");
    expect(app.texts()).not.toContain(peerNote.body);
    await app.keyboard.press("escape");
    expect(app.accessibility(control)?.pressed).toBe("false");
    expect(app.texts()).toContain(peerNote.body);
  });

  test("switching tabs selects the corresponding content and respects disabled Memory", async () => {
    const app = await open("base");
    await app.press(part("base", "tab-todos"));
    expect(app.accessibility(part("base", "tab-todos"))?.selected).toBe(true);
    expect(app.texts()).toContain(knowledgeTodos[0].text);
    expect(app.texts()).not.toContain(peerNote.body);
    const hiddenMemory = await open("memory-disabled");
    expect(hiddenMemory.count(part("memory-disabled", "tab-memory"))).toBe(0);
    expect(hiddenMemory.accessibility(part("memory-disabled", "tab-notes"))?.selected).toBe(true);
  });
});
