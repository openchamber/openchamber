import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { commandScore, filterAndSort } from "../../src/ui/command-score";
import { commandItems } from "../../src/ui/command.states";
import { expectHeightsAndFills } from "../helpers/reference-a";
import { openUnit, probeCount } from "../helpers/open-unit";
import reactDark from "../../units/command/react.dark.layout.json";
import reactLight from "../../units/command/react.light.layout.json";

const reference = { light: reactLight, dark: reactDark };
const SEARCH = "id:palette-root >> label:Commands";

const CMDK_SCORES: [string, string, string[], number][] = [
  ["New session", "nss", [], 0.16744343529970956],
  ["New session", "new", [], 0.989901],
  ["New session", "session", [], 0.9],
  ["Settings", "se", [], 0.989901],
  ["Archived sessions", "se", [], 0.891],
  ["New session", "se", [], 0.891],
  ["Open project", "folder", ["folder"], 0.9],
  ["Open project", "op", [], 0.989901],
  ["Open project", "pj", [], 0.15116721147],
  ["Light theme", "th", [], 0.891],
  ["Dark theme", "dt", [], 0.8909109000000001],
  ["Dark theme", "zzzz", [], 0],
  ["src/ui/command-score.ts", "cs", [], 0.7128000000000001],
  ["Toggle Theme", "tt", ["dark", "light"], 0.8908218089100001],
  ["Settings", "SET", [], 0.9898020099],
  ["New session", "ne ss", [], 0.0285509512303389],
  ["foo-bar_baz", "fbb", [], 0.7128000000000001],
];

describe("Command scoring", () => {
  test("scores every query as the React list's matcher does", () => {
    for (const [value, query, keywords, expected] of CMDK_SCORES) {
      expect({ value, query, score: commandScore(value, query, keywords) }).toEqual({ value, query, score: expected });
    }
  });

  test("a query drops what does not match, ranks the rest and puts the best group first", () => {
    expect(filterAndSort(commandItems, "se").map((item) => item.id)).toEqual(["settings", "new-session", "archived"]);
    expect(filterAndSort(commandItems, "th").map((item) => item.id)).toEqual(["theme-light", "theme-dark"]);
    expect(filterAndSort(commandItems, "dt").map((item) => item.id)).toEqual(["theme-dark"]);
    expect(filterAndSort(commandItems, "").map((item) => item.id)).toEqual(commandItems.map((item) => item.id));
  });
});

describe("Command", () => {
  test("End and Home move the highlight, arrows stop at either edge", async () => {
    const app = await openUnit("command");
    await app.keyboard.press("tab");
    await app.keyboard.press("end");
    await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, "palette:select:theme-dark")).toBe(1);
    await app.keyboard.press("home");
    await app.keyboard.press("up");
    await app.keyboard.press("return");
    expect(probeCount(app, "palette:select:new-session")).toBe(1);
  });

  test("Escape preserves the search text", async () => {
    const app = await openUnit("command");
    await app.type(SEARCH, "folder");
    await app.keyboard.press("escape");
    expect(app.shows("id:palette-open-project")).toBe(true);
    expect(app.shows("id:palette-new-session")).toBe(false);
  });
  test("the first item is highlighted at the start", async () => {
    const app = await openUnit("command");
    expectReactBox({ id: "palette-new-session", fill: app.viewStyle("id:palette-new-session")?.backgroundColor ?? null }, {
      id: "palette-new-session", fill: reactLight.nodes.find((node) => node.testID === "palette-new-session")?.background,
    });
  });

  test("typing filters by the fuzzy match, keywords included", async () => {
    const app = await openUnit("command");
    await app.type(SEARCH, "nss");
    expect(app.shows("id:palette-new-session")).toBe(true);
    expect(app.shows("id:palette-open-project")).toBe(false);
    const rows = ["palette-new-session", "palette-settings", "palette-archived"].map((id) => app.layout(`id:${id}`)?.y ?? 0);
    expect([...rows].sort((a, b) => a - b)).toEqual(rows);
    await app.clear(SEARCH);
    await app.type(SEARCH, "folder");
    expect(app.shows("id:palette-open-project")).toBe(true);
    expect(app.shows("id:palette-new-session")).toBe(false);
  });

  test("Down moves the highlight past a disabled item and Return chooses it", async () => {
    const app = await openUnit("command");
    await app.keyboard.press("tab");
    for (let step = 0; step < 3; step += 1) await app.keyboard.press("down");
    await app.keyboard.press("return");
    expect(probeCount(app, "palette:select:archived")).toBe(0);
    expect(probeCount(app, "palette:select:theme-light")).toBe(1);
  });

  test("a press on a row chooses it", async () => {
    const app = await openUnit("command");
    await app.press("id:palette-settings");
    expect(probeCount(app, "palette:select:settings")).toBe(1);
  });

  test("a disabled item takes no press and is dimmed to half", async () => {
    const app = await openUnit("command");
    await app.press("id:palette-archived").catch(() => undefined);
    expect(probeCount(app, "palette:select:archived")).toBe(0);
    expect(app.viewStyle("id:palette-archived")?.effectiveOpacity).toBe(0.5);
  });

  test("a query that matches nothing shows the empty text and no rows", async () => {
    const app = await openUnit("command");
    expect(app.shows("id:palette-empty-empty")).toBe(true);
    expect(app.texts()).toContain("No results found.");
    expect(app.count("id:palette-empty-new-session")).toBe(0);
    expect(app.shows("id:palette-empty")).toBe(true);
  });

  test("the list is a listbox of options named by their labels", async () => {
    const app = await openUnit("command");
    const list = app.accessibility("id:palette-root");
    const options = JSON.stringify(list);
    expect(options).toContain('"role":"listbox"');
    expect(options).toContain('"name":"Open project"');
  });

  for (const scheme of ["light", "dark"] as const) {
    test(`every part has the React height and fill (${scheme})`, async () => {
      const app = await openUnit("command", { colorScheme: scheme });
      expectHeightsAndFills(app, reference[scheme]);
    });

    test(`the pointer over a row highlights it, as the React list's pointer selection does (${scheme})`, async () => {
      const app = await openUnit("command", { colorScheme: scheme });
      const selected = reference[scheme].nodes.find((node) => node.testID === "palette-new-session")?.background;
      await app.hover("id:palette-open-project");
      expectReactBox({ id: "palette-open-project", fill: app.viewStyle("id:palette-open-project")?.backgroundColor ?? null }, {
        id: "palette-open-project", fill: selected,
      });
      expect(app.viewStyle("id:palette-new-session")?.backgroundColor ?? null).toBe(null);
    });
  }
});
