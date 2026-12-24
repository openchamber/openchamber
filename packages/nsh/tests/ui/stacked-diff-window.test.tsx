import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { stackedDiffWindowStates } from "../../src/ui/stacked-diff-window.states";
import reactDark from "../../units/stacked-diff-window/react.dark.layout.json";
import reactLight from "../../units/stacked-diff-window/react.light.layout.json";
import { PROBE_KEY } from "../../harness/probe";
import { openUnit, probeCount } from "../helpers/open-unit";

const ids = stackedDiffWindowStates.flatMap(({ id, files }) => [
  `${id}-frame`,
  ...files.flatMap((_file, index) => [`${id}-row-${index}`, `${id}-row-${index}-placeholder`, `${id}-row-${index}-spacer`, `${id}-entry-${index}`]),
]);

const state = (id: string) => stackedDiffWindowStates.find((candidate) => candidate.id === id)!;
const path = (id: string, index: number) => state(id).files[index].path;

describe("StackedDiffWindow", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("stacked-diff-window", { colorScheme: scheme });
      for (const id of ids) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("stacked-diff-window");
    const texts = app.texts();
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
  });

  test("without windowing every file renders its entry", async () => {
    const app = await openUnit("stacked-diff-window");
    for (const index of [0, 1, 2]) {
      expect(app.count(`id:stacked-diff-live-entry-${index}`)).toBe(1);
      expect(app.count(`id:stacked-diff-live-row-${index}-placeholder`)).toBe(0);
    }
    for (let index = 0; index < 3; index++) expect(probeCount(app, `stacked-diff-live-live:${path("stacked-diff-live", index)}:live`)).toBe(0);
  });

  test("a windowed row far from the viewport is a placeholder button named by its path", async () => {
    const app = await openUnit("stacked-diff-window");
    for (const [index, file] of state("stacked-diff-windowed").files.entries()) {
      const id = `stacked-diff-windowed-row-${index}-placeholder`;
      expect(app.layout(`id:${id}`)?.height).toBe(36);
      const node = app.accessibility(`id:${id}`);
      expect({ role: node?.role, name: node?.name, expanded: node?.expanded ?? false, disabled: node?.disabled ?? false }).toEqual({
        role: "button", name: file.path, expanded: false, disabled: false,
      });
      expect(app.enabled(`id:${id}`)).toBe(true);
      expect(app.count(`id:stacked-diff-windowed-entry-${index}`)).toBe(0);
      expect(probeCount(app, `stacked-diff-windowed-live:${file.path}:live`)).toBe(0);
    }
    expect(probeCount(app, "stacked-diff-windowed-register")).toBe(3);
  });

  test("rows within the scroll viewport render their entry and report it live", async () => {
    const app = await openUnit("stacked-diff-window");
    for (const [index, file] of state("stacked-diff-near").files.entries()) {
      expect(app.count(`id:stacked-diff-near-entry-${index}`)).toBe(1);
      expect(app.count(`id:stacked-diff-near-row-${index}-placeholder`)).toBe(0);
      expect(probeCount(app, `stacked-diff-near-live:${file.path}:live`)).toBe(1);
    }
    expect(probeCount(app, "stacked-diff-near-register")).toBe(3);
  });

  test("a pinned row stays live and reports it, an expanded one keeps its height", async () => {
    const app = await openUnit("stacked-diff-window");
    expect(app.count("id:stacked-diff-expanded-pinned-entry-1")).toBe(1);
    expect(app.count("id:stacked-diff-expanded-pinned-row-1-placeholder")).toBe(0);
    expect(probeCount(app, `stacked-diff-expanded-pinned-live:${path("stacked-diff-expanded-pinned", 1)}:live`)).toBe(1);
    expect(probeCount(app, `stacked-diff-expanded-pinned-live:${path("stacked-diff-expanded-pinned", 1)}:idle`)).toBe(0);
    expect(app.layout("id:stacked-diff-expanded-pinned-row-0")?.height).toBe(196);
    expect(app.accessibility("id:stacked-diff-expanded-pinned-row-0-placeholder")?.expanded).toBe(true);
  });

  test("pressing a placeholder activates it once and hands the focus to its live entry", async () => {
    const app = await openUnit("stacked-diff-window");
    const first = path("stacked-diff-windowed", 0);
    expect(app.count("id:stacked-diff-windowed-row-0-spacer")).toBe(0);
    await app.press("id:stacked-diff-windowed-row-0-placeholder");
    expect(probeCount(app, `stacked-diff-windowed-activate:${first}:open`)).toBe(1);
    await app.waitFor("id:stacked-diff-windowed-entry-0");
    expect(app.count("id:stacked-diff-windowed-row-0-placeholder")).toBe(0);
    expect(app.count("id:stacked-diff-windowed-row-0-spacer")).toBe(0);
    expect(probeCount(app, `stacked-diff-windowed-live:${first}:live`)).toBeGreaterThanOrEqual(1);
    await app.keyboard.press("enter");
    expect(probeCount(app, `stacked-diff-windowed-activate:${first}:open`)).toBe(1);
  });

  test("an expanded row gets its height back when the focus leaves it", async () => {
    const app = await openUnit("stacked-diff-window");
    await app.press("id:stacked-diff-windowed-row-0-placeholder");
    await app.waitFor("id:stacked-diff-windowed-entry-0");
    await app.press("id:stacked-diff-windowed-row-1-placeholder");
    await app.waitFor("id:stacked-diff-windowed-row-0-spacer");
    expect(app.layout("id:stacked-diff-windowed-row-0-placeholder")?.height).toBe(36);
    expect(app.layout("id:stacked-diff-windowed-row-0")?.height).toBe(196);
    expect(app.accessibility("id:stacked-diff-windowed-row-0-placeholder")?.expanded).toBe(true);
    expect(app.count("id:stacked-diff-windowed-entry-1")).toBe(1);
    expect(app.storage()[PROBE_KEY].split("\n")).toContain(`stacked-diff-windowed-live:${path("stacked-diff-windowed", 0)}:idle`);
  });

  test("pressing an expanded placeholder collapses it and brings its entry in", async () => {
    const app = await openUnit("stacked-diff-window");
    const first = path("stacked-diff-expanded-pinned", 0);
    await app.press("id:stacked-diff-expanded-pinned-row-0-placeholder");
    expect(probeCount(app, `stacked-diff-expanded-pinned-activate:${first}:close`)).toBe(1);
    await app.waitFor("id:stacked-diff-expanded-pinned-entry-0");
    expect(app.count("id:stacked-diff-expanded-pinned-row-0-placeholder")).toBe(0);
  });

  test("no files draw nothing", async () => {
    const app = await openUnit("stacked-diff-window");
    expect(app.count("id:stacked-diff-empty-row-0")).toBe(0);
    expect(app.layout("id:stacked-diff-empty-frame")?.height ?? 0).toBe(0);
  });
});
