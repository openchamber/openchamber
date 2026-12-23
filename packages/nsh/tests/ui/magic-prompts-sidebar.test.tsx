import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { defaultMagicPromptId, magicPromptGroups } from "../../src/ui/magic-prompts-sidebar-items";
import { magicPromptsSidebarStates, unmatchedPromptSelection } from "../../src/ui/magic-prompts-sidebar.states";
import interactions from "../../units/magic-prompts-sidebar/interactions.json";
import reactDark from "../../units/magic-prompts-sidebar/react.dark.layout.json";
import reactLight from "../../units/magic-prompts-sidebar/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

type Theme = "light" | "dark";
type App = Awaited<ReturnType<typeof openUnit>>;
type ReferenceNode = {
  testID: string | null;
  bounds: { y: number; height: number };
  background: string | null;
  text: string | null;
  states: { hover: { background: string | null }; active: { background: string | null } };
};

const unit = "magic-prompts-sidebar";
const [base] = magicPromptsSidebarStates;
const items = magicPromptGroups.flatMap((group) => [...group.items]);
const selector = (id: string) => `id:${id}`;
const row = (frame: string, id: string) => `${frame}-${id}`;
const fill = (app: App, id: string) => app.viewStyle(selector(id))?.backgroundColor ?? null;

const refs = { light: reactLight, dark: reactDark } satisfies Record<Theme, { nodes: ReferenceNode[] }>;

function reference(scheme: Theme, id: string): ReferenceNode {
  const node = refs[scheme].nodes.find((entry: ReferenceNode) => entry.testID === id);
  if (!node) throw new Error(`No ${scheme} React layout node for ${id}`);
  return node;
}

async function openSidebar(colorScheme: Theme = "light", state?: string) {
  const app = await openUnit(unit, { colorScheme }, state === undefined ? {} : { state });
  await app.waitFor(selector(`${base.id}-title`));
  return app;
}

function expectSelection(app: App, frame: string, id: string, scheme: Theme) {
  const selectedFill = reference(scheme, row(frame, defaultMagicPromptId)).background;
  expect(selectedFill).not.toBeNull();
  expectReactBox({ id: row(frame, id), fill: fill(app, row(frame, id)) }, { id: row(frame, id), fill: selectedFill });
  if (id !== defaultMagicPromptId) expect(fill(app, row(frame, defaultMagicPromptId))).toBeNull();
}

const pressResults = new Map([
  ["press", "git.pr.generate"],
  ["press-selected", defaultMagicPromptId],
  ["keyboard-enter", "git.pr.generate"],
  ["keyboard-space", "walkthrough"],
  ["keyboard-shift-tab", defaultMagicPromptId],
  ["narrow-press", "git.conflict.resolve"],
  ["rtl-press", "git.pr.generate"],
]);

describe("MagicPromptsSidebar", () => {
  for (const scheme of ["light", "dark"] as const) {
    test(`renders React's heights, fills and texts in every frame (${scheme})`, async () => {
      const app = await openSidebar(scheme);
      for (const { id } of magicPromptsSidebarStates) {
        const list = reference(scheme, `${id}-list`);
        const visibleRows = items.map((item) => row(id, item.id)).filter((rowId) => {
          const { y, height } = reference(scheme, rowId).bounds;
          return y + height <= list.bounds.y + list.bounds.height - 1;
        });
        expect(visibleRows.length).toBeGreaterThan(0);

        for (const nodeId of [`${id}-frame`, id, `${id}-header`, `${id}-title`, `${id}-description`, `${id}-list`, ...visibleRows]) {
          const expected = reference(scheme, nodeId);
          const actual = app.layout(selector(nodeId));
          expect({ id: nodeId, shown: actual !== null }).toEqual({ id: nodeId, shown: true });
          expectReactBox({ id: expected?.testID, height: actual?.height }, { id: expected?.testID, height: expected.bounds.height });
          expectReactBox({ id: nodeId, fill: fill(app, nodeId) }, { id: nodeId, fill: expected.background });
          if (expected.text) expect(app.texts()).toContain(expected.text);
        }
        expectSelection(app, id, defaultMagicPromptId, scheme);
      }
    });

    for (const interaction of interactions) {
      test(`${interaction.id} (${scheme})`, async () => {
        const app = await openSidebar(scheme);
        const frame = magicPromptsSidebarStates.find((state) => state.id === interaction.from);
        if (!frame) throw new Error(`Unknown starting frame ${interaction.from}`);

        for (const step of interaction.steps) {
          if ("hover" in step) {
            await app.hover(selector(step.hover));
            const expected = reference(scheme, step.hover).states;
            expectReactBox({ id: step.hover, hover: fill(app, step.hover) }, { id: step.hover, hover: expected.hover.background });
            expect(expected.active.background).toBe(expected.hover.background);
          } else if ("press" in step) {
            await app.press(selector(step.press));
          } else {
            await app.keyboard.press(step.key.toLowerCase());
          }
        }

        const selected = pressResults.get(interaction.id.slice(unit.length + 1));
        expectSelection(app, frame.id, selected ?? defaultMagicPromptId, scheme);
        for (const item of items) {
          expect(probeCount(app, `${frame.id}:setSelectedPromptId:${item.id}`)).toBe(item.id === selected ? 1 : 0);
          expect(probeCount(app, `${frame.id}:onItemSelect:${item.id}`)).toBe(frame.onItemSelect && item.id === selected ? 1 : 0);
        }
      });
    }
  }

  test("exposes the translated heading and every prompt as an enabled, named button", async () => {
    const app = await openSidebar();
    const titleId = `${base.id}-title`;
    expect(app.accessibility(selector(titleId))).toMatchObject({
      role: "header",
      level: 2,
      name: reference("light", titleId).text,
    });

    const listId = `${base.id}-list`;
    const list = reference("light", listId).bounds;
    for (const item of items) {
      const id = row(base.id, item.id);
      const { bounds, text } = reference("light", id);
      if (!app.shows(selector(id)) || app.layout(selector(id))?.clipped) {
        await app.scroll(selector(listId), bounds.y + bounds.height - (list.y + list.height) + 16);
        await app.waitFor(selector(id));
      }
      expect(text).toBeTruthy();
      expect(app.accessibility(selector(id))).toMatchObject({ role: "button", name: text, disabled: false });
      await app.press(selector(id));
      expect(probeCount(app, `${base.id}:setSelectedPromptId:${item.id}`)).toBe(1);
      expect(probeCount(app, `${base.id}:onItemSelect:${item.id}`)).toBe(1);
    }
  });

  test("an unmatched selection leaves all rows unselected until a template is chosen", async () => {
    const app = await openSidebar("light", unmatchedPromptSelection.id);
    expect(fill(app, row(base.id, defaultMagicPromptId))).toBeNull();
    expect(fill(app, row(base.id, "git.pr.generate"))).toBeNull();
    await app.press(selector(row(base.id, "git.pr.generate")));
    expectSelection(app, base.id, "git.pr.generate", "light");
  });
});
