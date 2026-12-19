import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import { literal } from "../helpers/selector";

import { folderGonePaneStates } from "../../src/ui/folder-gone-pane.states";
import interactions from "../../units/folder-gone-pane/interactions.json";
import reactDark from "../../units/folder-gone-pane/react.dark.layout.json";
import reactLight from "../../units/folder-gone-pane/react.light.layout.json";
import { openUnit } from "../helpers/open-unit";

type ReferenceNode = {
  testID: string;
  bounds: { height: number };
  background: string | null;
  text: string | null;
};

describe("FolderGonePane", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every pane has React's height, fill, and text (${scheme})`, async () => {
      const app = await openUnit("folder-gone-pane", { colorScheme: scheme });
      const nodes = new Map<string, ReferenceNode>(react.nodes.map((node: ReferenceNode) => [node.testID, node] as const));
      const expectedTexts = [];
      for (const { id, props } of folderGonePaneStates) {
        for (const part of [id, `${id}-frame`, `${id}-icon`]) {
          const expected = nodes.get(part);
          expect(expected).toBeDefined();
          expect(app.count(`id:${part}`)).toBe(1);
          expectReactBox({ id: part, height: app.layout(`id:${part}`)?.height, fill: app.viewStyle(`id:${part}`)?.backgroundColor ?? null }, {
            id: part, height: expected?.bounds.height, fill: expected?.background,
          });
        }
        const title = nodes.get(`${id}-title`)?.text;
        const body = nodes.get(`${id}-body`)?.text;
        expect(title).toBeTruthy();
        expect(body).toBeTruthy();
        expectedTexts.push(title, body);
        expect(app.accessibility(`id:${id}`)).toMatchObject({
          role: "group",
          label: `${title} ${body}`,
        });
        if (props.directory) expect(app.accessibility(`id:${id}`)?.description).toBe(props.directory);
      }
      expect(app.texts()).toEqual(expectedTexts);
      expect(app.count("role:button")).toBe(0);
      expect(app.count("role:link")).toBe(0);
      expect(app.count("role:image")).toBe(0);
    });
  }

  test("names the folder and distinguishes a known machine from an unnamed or missing one", async () => {
    const app = await openUnit("folder-gone-pane");
    const prefixByState = {
      base: "archive видалено.",
      machine: "reports видалено на Build Mac.",
      "missing-machine": "backups видалено на Машина.",
      "empty-machine-name": "notes видалено на Машина.",
      "empty-directory": "/ видалено.",
      root: "/ видалено.",
    };
    for (const [state, prefix] of Object.entries(prefixByState)) {
      const body = `${prefix} Розмову можна читати; файли, Git, термінал і перегляди потребують теки.`;
      expect(app.accessibility(`id:folder-gone-pane-${state}`)?.label).toBe(`Теки цієї сесії більше немає ${body}`);
      expect(app.texts()).toContain(body);
    }
  });

  for (const { id, from, steps } of interactions) {
    test(id, async () => {
      const app = await openUnit("folder-gone-pane", { platform: "linux", clock: {} });
      const state = folderGonePaneStates.find(({ id: stateId }) => stateId === from);
      const hint = `id:${from}-path`;
      expect(state).toBeDefined();
      expect(app.shows(hint)).toBe(false);
      for (const step of steps) {
        await app.hover(`id:${step.hover}`);
        await app.clock?.runFor(600);
        const overBody = step.hover === `${from}-body`;
        if (overBody && state?.props.directory) {
          expect(app.shows(hint)).toBe(true);
          expect(app.shows(`${hint} >> text:${literal(state.props.directory)}`)).toBe(true);
        } else {
          expect(app.shows(hint)).toBe(false);
        }
      }
    });
  }

  test("Tab does not show the path hint", async () => {
    const app = await openUnit("folder-gone-pane", { platform: "linux", clock: {} });
    await app.keyboard.press("tab");
    await app.clock?.runFor(600);
    expect(app.shows("id:folder-gone-pane-base-path")).toBe(false);
  });
});
