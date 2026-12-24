import { expectReactBox, matchesReactHeight } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROMPT_HISTORY_LIVE_ID, promptHistorySearchPanelStates } from "../../src/ui/prompt-history-search-panel.states";
import reactDark from "../../units/prompt-history-search-panel/react.dark.layout.json";
import reactLight from "../../units/prompt-history-search-panel/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const LIVE = PROMPT_HISTORY_LIVE_ID;
const IDS = [...promptHistorySearchPanelStates.map((state) => state.id), LIVE];

const rows = (app: App, id: string): number => {
  let count = 0;
  while (app.count(`id:${id}-row-${count}`) > 0) count += 1;
  return count;
};

const selectedText = (app: App, id: string): string => {
  for (let index = 0; index < rows(app, id); index += 1) {
    if (app.accessibility(`id:${id}-row-${index}`)?.selected) return app.accessibility(`id:${id}-row-${index}`)?.name ?? "";
  }
  return "";
};

const focusLive = async (app: App) => {
  await app.type(`id:${LIVE}-input`, "");
};

describe("PromptHistorySearchPanel", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every panel has React's height, ${scheme}`, async () => {
      const app = await openUnit("prompt-history-search-panel", { colorScheme: scheme });
      let compared = 0;
      for (const id of IDS) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === `${id}-panel`);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}-panel`)?.height }, { id, height: expected.bounds.height });
      }
      expect(compared).toBe(IDS.length);
    });
  }

  test("the anchor clearance caps the whole panel as React's hook does", async () => {
    const app = await openUnit("prompt-history-search-panel");
    expect(app.layout("id:prompt-history-search-panel-clearance-140-panel")?.height).toBeLessThanOrEqual(140 - 8 - 12);
    expect(matchesReactHeight(app.layout("id:prompt-history-search-panel-clearance-0-panel")?.height, 0)).toBe(true);
  });

  test("Enter loads the newest matching prompt", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await focusLive(app);
    await app.keyboard.press("enter");
    expect(probeCount(app, `${LIVE}:pick:newest full text prompt`)).toBe(1);
  });

  test("a seeded query filters full prompt text and starts on the newest match", async () => {
    const app = await openUnit("prompt-history-search-panel");
    expect(app.value("id:prompt-history-search-panel-query-input")).toBe("full text");
    expect(rows(app, "prompt-history-search-panel-query")).toBe(1);
    expect(rows(app, "prompt-history-search-panel-several")).toBe(3);
    expect(selectedText(app, "prompt-history-search-panel-several")).toContain("newest full text prompt");
    await app.type("id:prompt-history-search-panel-several-input", "");
    await app.keyboard.press("enter");
    expect(probeCount(app, "prompt-history-search-panel-several:pick:newest full text prompt")).toBe(1);
  });

  test("typing a query resets the selection to the newest match", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await focusLive(app);
    await app.keyboard.press("up");
    expect(selectedText(app, LIVE)).toContain("Перевір");
    await app.type(`id:${LIVE}-input`, "prompt");
    expect(rows(app, LIVE)).toBe(3);
    expect(selectedText(app, LIVE)).toContain("newest full text prompt");
  });

  test("bare, Ctrl and Cmd arrows and Ctrl+P/N step without wrapping", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await focusLive(app);
    for (const key of ["up", "ctrl+up", "cmd+up", "ctrl+p", "up", "up"]) await app.keyboard.press(key);
    expect(selectedText(app, LIVE)).toContain("oldest prompt");
    await app.keyboard.press("down");
    expect(selectedText(app, LIVE)).toContain("Review the release notes");
    for (const key of ["ctrl+down", "cmd+down", "ctrl+n", "down"]) await app.keyboard.press(key);
    expect(selectedText(app, LIVE)).toContain("newest full text prompt");
  });

  test("modified arrows, Home, End and Ctrl+J/K do not move the highlight or pick", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await focusLive(app);
    for (const key of ["shift+up", "ctrl+shift+up", "alt+up", "ctrl+shift+p", "home", "end", "ctrl+j", "ctrl+k"]) await app.keyboard.press(key);
    expect(selectedText(app, LIVE)).toContain("newest full text prompt");
    expect(probeCount(app, `${LIVE}:pick:newest full text prompt`)).toBe(0);
  });

  test("exactly one row is selected after keyboard navigation", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await focusLive(app);
    await app.keyboard.press("up");
    const selected = [...Array(rows(app, LIVE)).keys()].filter((index) => app.accessibility(`id:${LIVE}-row-${index}`)?.selected);
    expect(selected).toEqual([3]);
  });

  test("repeated open requests step older from the current selection", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await focusLive(app);
    await app.press(`id:${LIVE}-older`);
    expect(selectedText(app, LIVE)).toContain("Перевір");
    await app.press(`id:${LIVE}-older`);
    expect(selectedText(app, LIVE)).toContain("middle prompt");
  });

  test("restarts at the newest match when the history is replaced", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await focusLive(app);
    await app.keyboard.press("up");
    await app.press(`id:${LIVE}-replace`);
    expect(selectedText(app, LIVE)).toContain("replacement newest");
    await app.keyboard.press("enter");
    expect(probeCount(app, `${LIVE}:pick:replacement newest`)).toBe(1);
  });

  test("Enter with no result picks nothing", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await app.type("id:prompt-history-search-panel-no-matches-input", "");
    await app.keyboard.press("enter");
    expect(app.storage()["__probe__"] ?? "").not.toContain("prompt-history-search-panel-no-matches:pick");
  });

  test("the empty and no-match states say why nothing shows", async () => {
    const app = await openUnit("prompt-history-search-panel");
    expect(app.count("id:prompt-history-search-panel-empty-empty")).toBe(1);
    expect(app.count("id:prompt-history-search-panel-empty-no-matches")).toBe(0);
    expect(app.count("id:prompt-history-search-panel-no-matches-no-matches")).toBe(1);
    expect(app.count("id:prompt-history-search-panel-no-matches-empty")).toBe(0);
    expect(rows(app, "prompt-history-search-panel-no-matches")).toBe(0);
    expect(app.texts().join("\n")).toContain("No prompts to search yet");
    expect(app.texts().join("\n")).toContain("No matching prompts");
  });

  test("rows show attachment counts in the singular and plural", async () => {
    const app = await openUnit("prompt-history-search-panel");
    const texts = app.texts().join("\n");
    expect(texts).toContain("1 attachment");
    expect(texts).toContain("2 attachments");
  });

  test("close dismisses without picking; Escape dismisses; focus leaving closes with blur", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await focusLive(app);
    await app.press(`id:${LIVE}-close`);
    expect(probeCount(app, `${LIVE}:close:dismiss`)).toBe(1);
    expect(probeCount(app, `${LIVE}:pick:newest full text prompt`)).toBe(0);
    await focusLive(app);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${LIVE}:close:dismiss`)).toBe(2);
    await app.type("id:prompt-history-search-panel-query-input", "");
    expect(probeCount(app, `${LIVE}:close:blur`)).toBeGreaterThan(0);
  });

  test("pressing a row picks that prompt", async () => {
    const app = await openUnit("prompt-history-search-panel");
    await app.press(`id:${LIVE}-row-0`);
    expect(probeCount(app, `${LIVE}:pick:oldest prompt`)).toBe(1);
  });

  test("the field is a combo box that controls the list and names the highlighted row", async () => {
    const app = await openUnit("prompt-history-search-panel");
    const field = app.accessibility(`id:${LIVE}-input`);
    expect(field?.role).toBe("combobox");
    expect(field?.expanded).toBe(true);
    expect(field?.label).toBe("Search prompt history");
    expect(app.accessibility(`id:${LIVE}-listbox`)?.role).toBe("listbox");
    expect(app.accessibility(`id:${LIVE}-row-0`)?.role).toBe("option");
  });
});
