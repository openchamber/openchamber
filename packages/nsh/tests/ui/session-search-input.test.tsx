import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { SESSION_SEARCH_EXTERNAL_VALUE, SESSION_SEARCH_LIVE_ID, sessionSearchInputStates } from "../../src/ui/session-search-input.states";
import reactDark from "../../units/session-search-input/react.dark.layout.json";
import reactLight from "../../units/session-search-input/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const live = SESSION_SEARCH_LIVE_ID;
const liveInput = `id:${live}-input`;
const liveClear = `id:${live}-clear`;

function searches(app: Awaited<ReturnType<typeof openUnit>>, id: string): string[] {
  const recorded = app.storage().__probe__ ?? "";
  return recorded
    .split("\n")
    .filter((call) => call.startsWith(`${id}:search:`))
    .map((call) => call.slice(`${id}:search:`.length));
}

function openSearch() {
  return openUnit("session-search-input", { clock: {} });
}

describe("SessionSearchInput", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("session-search-input", { colorScheme: scheme });
      const stateIDs = sessionSearchInputStates.flatMap(({ id, trailingCount, props }) => [
        `${id}-frame`, id, `${id}-input`,
        ...(props.value ? [`${id}-clear`] : []),
        ...(trailingCount === undefined ? [] : [`${id}-trailing`]),
      ]);
      for (const id of [...stateIDs, `${live}-frame`, live, `${live}-input`]) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        expect(app.count(`id:${id}`)).toBe(1);
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
    });

    test(`regular, quiet and clear hover use React's fills, ${scheme}`, async () => {
      const app = await openUnit("session-search-input", { clock: {}, colorScheme: scheme });
      for (const part of ["empty", "quiet", "filled-clear"]) {
        const id = `session-search-input-${part}`;
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) throw new Error(`React layout is missing ${id}`);
        await app.hover(`id:${id}`);
        expectReactBox({ id, hover: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, { id, hover: expected.states.hover.background });
      }
      const filled = "id:session-search-input-filled";
      const resting = react.nodes.find((node: { testID: string | null }) => node.testID === "session-search-input-filled");
      expect(resting).toBeDefined();
      await app.type("id:session-search-input-empty-input", "draft");
      await app.keyboard.press("escape");
      await app.keyboard.press("tab");
      await app.hover(filled);
      expectReactBox({ id: filled, fill: app.viewStyle(filled)?.backgroundColor ?? null }, { id: filled, fill: resting?.background });
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("session-search-input");
    const trailing = reactLight.nodes.find((node: { testID: string | null }) => node.testID === "session-search-input-trailing-trailing");
    expect(trailing?.text).toBe("3");
    for (const node of reactLight.nodes) if (node.text) expect(app.texts()).toContain(node.text);
  });

  test("typing restarts the debounce and searches the final trimmed query", async () => {
    const app = await openSearch();
    await app.type(liveInput, "  committed");
    await app.wait(99);
    expect(searches(app, live)).toEqual([]);
    await app.type(liveInput, " query  ");
    await app.wait(99);
    expect(searches(app, live)).toEqual([]);
    await app.wait(1);
    expect(searches(app, live)).toEqual(["committed query"]);
  });

  test("a space typed before the debounce fires survives the commit", async () => {
    const app = await openSearch();
    await app.type(liveInput, "hello ");
    await app.wait(100);
    expect(searches(app, live)).toEqual(["hello"]);
    expect(app.value(liveInput)).toBe("hello ");
    await app.type(liveInput, "world");
    await app.wait(100);
    expect(searches(app, live)).toEqual(["hello", "hello world"]);
  });

  test("Return searches at once and the pending search does not run again", async () => {
    const app = await openSearch();
    await app.type(liveInput, "query");
    await app.keyboard.press("enter");
    expect(searches(app, live)).toEqual(["query"]);
    await app.wait(100);
    expect(searches(app, live)).toEqual(["query"]);
  });

  test("the clear button cancels pending work, searches the empty query once and goes", async () => {
    const app = await openSearch();
    await app.type(liveInput, "query");
    await app.wait(100);
    await app.type(liveInput, " outdated");
    await app.press(liveClear);
    expect(searches(app, live)).toEqual(["query", ""]);
    expect(app.value(liveInput)).toBe("");
    await app.wait(100);
    expect(searches(app, live)).toEqual(["query", ""]);
    expect(app.count(liveClear)).toBe(0);
  });

  test("emptying the field searches the empty query at once", async () => {
    const app = await openSearch();
    await app.type(liveInput, "query");
    await app.wait(100);
    await app.clear(liveInput);
    expect(searches(app, live)).toEqual(["query", ""]);
    await app.type(liveInput, "   ");
    await app.wait(100);
    expect(searches(app, live)).toEqual(["query", ""]);
    expect(app.value(liveInput)).toBe("   ");
  });

  test("Escape clears the draft first, then closes", async () => {
    const app = await openSearch();
    await app.type(liveInput, "unsent");
    await app.keyboard.press("escape");
    expect(app.value(liveInput)).toBe("");
    expect(probeCount(app, `${live}:close`)).toBe(0);
    await app.wait(100);
    expect(searches(app, live)).toEqual([]);
    await app.keyboard.press("escape");
    expect(probeCount(app, `${live}:close`)).toBe(1);
    expect(probeCount(app, "session-search-input:parent-escape")).toBe(0);
    expect(app.count(liveInput)).toBe(0);
  });

  test("Escape in the focused field beats the app's Escape binding and takes the clear button away", async () => {
    const app = await openSearch();
    await app.type(liveInput, "command palette");
    expect(app.shows(liveClear)).toBe(true);
    await app.keyboard.press("escape");
    expect(probeCount(app, "session-search-input:parent-escape")).toBe(0);
    expect(app.value(liveInput)).toBe("");
    expect(app.shows(liveClear)).toBe(false);
  });

  test("external values replace unsent text and cancel the debounce", async () => {
    const app = await openSearch();
    await app.type(liveInput, "pending");
    await app.keyboard.press("f2");
    expect(app.value(liveInput)).toBe(SESSION_SEARCH_EXTERNAL_VALUE);
    await app.wait(100);
    expect(searches(app, live)).toEqual([]);
    await app.type(liveInput, " unsent edit");
    await app.keyboard.press("f2");
    expect(app.value(liveInput)).toBe("");
    await app.wait(100);
    expect(searches(app, live)).toEqual([]);
  });

  test("changing active cancels the debounce and resets uncommitted input", async () => {
    const app = await openSearch();
    await app.type(liveInput, "pending");
    await app.keyboard.press("f3");
    expect(app.value(liveInput)).toBe("");
    await app.wait(100);
    await app.type(liveInput, "late hidden input");
    await app.keyboard.press("f3");
    expect(app.value(liveInput)).toBe("");
    await app.wait(100);
    expect(searches(app, live)).toEqual([]);
  });

  test("unmount cancels pending search", async () => {
    const app = await openSearch();
    await app.type(liveInput, "pending");
    await app.keyboard.press("f4");
    expect(app.count(liveInput)).toBe(0);
    await app.wait(100);
    expect(searches(app, live)).toEqual([]);
  });

  test("an inactive field remains editable and its clear button stays enabled, but neither searches nor clears", async () => {
    const app = await openSearch();
    const id = "session-search-input-inactive";
    expect(app.enabled(`id:${id}-input`)).toBe(true);
    expect(app.accessibility(`id:${id}-clear`)).toMatchObject({ role: "button", name: "Clear search", disabled: false });
    await app.type(`id:${id}-input`, " late");
    await app.keyboard.press("escape");
    expect(probeCount(app, "session-search-input:parent-escape")).toBe(1);
    expect(probeCount(app, `${id}:close`)).toBe(0);
    await app.submit(`id:${id}-input`);
    await app.wait(100);
    await app.press(`id:${id}-clear`);
    expect(searches(app, id)).toEqual([]);
    expect(app.value(`id:${id}-input`)).toBe("design review late");
  });

  test("an empty field without onClose lets Escape reach the parent", async () => {
    const app = await openSearch();
    const id = "session-search-input-empty";
    await app.type(`id:${id}-input`, "draft");
    await app.keyboard.press("escape");
    expect(app.value(`id:${id}-input`)).toBe("");
    expect(probeCount(app, "session-search-input:parent-escape")).toBe(0);
    await app.keyboard.press("escape");
    expect(probeCount(app, "session-search-input:parent-escape")).toBe(1);
    await app.wait(100);
    expect(searches(app, id)).toEqual([]);
  });

  test("quiet fields take the same dark chrome when focused or filled", async () => {
    const app = await openUnit("session-search-input", { colorScheme: "dark" });
    const quiet = "id:session-search-input-quiet";
    const filled = "id:session-search-input-quiet-filled";
    const fieldFill = reactDark.nodes.find((node: { testID: string | null }) => node.testID === "session-search-input-quiet-filled")?.background;
    expect(fieldFill).toBeTruthy();
    expect(app.viewStyle(quiet)?.backgroundColor ?? null).toBe(null);
    expectReactBox({ id: filled, fill: app.viewStyle(filled)?.backgroundColor ?? null }, { id: filled, fill: fieldFill });
    await app.type("id:session-search-input-inactive-input", " ");
    await app.keyboard.press("tab");
    await app.keyboard.press("tab");
    expectReactBox({ id: quiet, fill: app.viewStyle(quiet)?.backgroundColor ?? null }, { id: quiet, fill: fieldFill });
  });

  test("an empty field offers no clear button", async () => {
    const app = await openUnit("session-search-input");
    expect(app.count("id:session-search-input-empty-clear")).toBe(0);
    expect(app.count("id:session-search-input-quiet-clear")).toBe(0);
    expect(app.count("id:session-search-input-mobile-clear")).toBe(0);
    expect(app.count("id:session-search-input-filled-clear")).toBe(1);
  });

  test("trailing controls sit inside the field, before the clear button", async () => {
    const app = await openUnit("session-search-input");
    const id = "session-search-input-trailing";
    const field = app.layout(`id:${id}`);
    const trailing = app.layout(`id:${id}-trailing`);
    const clear = app.layout(`id:${id}-clear`);
    if (!field || !trailing || !clear) throw new Error("trailing state missing");
    expect(trailing.x >= field.x && trailing.x + trailing.width <= field.x + field.width).toBe(true);
    expect(trailing.x + trailing.width <= clear.x).toBe(true);
  });

  test("the label names the field when the placeholder is a short word", async () => {
    const app = await openUnit("session-search-input");
    const labelled = "id:session-search-input-labelled-input";
    expect(app.count(`${labelled} >> text:Search`)).toBe(1);
    expect(app.value(labelled)).toBe("");
    const explicit = app.accessibility(`${labelled} >> label:Search sessions`);
    expect(explicit).toMatchObject({ name: "Search sessions", disabled: false });
    if (!headless(app)) expect(explicit?.role).toBe("textbox");
    expect(app.accessibility("id:session-search-input-empty-input >> label:Search sessions...")).toMatchObject({
      name: "Search sessions...", disabled: false,
    });
  });

  test("the clear button is a button named by clearLabel", async () => {
    const app = await openUnit("session-search-input");
    const clear = app.accessibility("id:session-search-input-filled-clear");
    expect({ role: clear?.role, label: clear?.label }).toEqual({ role: "button", label: "Clear search" });
  });

  test("the placeholder and clear label follow the fixture's language", async () => {
    const app = await openUnit("session-search-input", {}, { locale: "uk" });
    const input = "id:session-search-input-narrow-input >> label:Пошук сесій...";
    const clear = "id:session-search-input-narrow-clear";
    await app.waitUntil(() => app.accessibility(clear)?.name === "Очистити пошук");
    expect(app.accessibility(input)?.name).toBe("Пошук сесій...");
  });

  test("a press on the clear button of a filled field searches the empty query once", async () => {
    for (const part of ["filled", "mobile-filled"]) {
      const app = await openSearch();
      const id = `session-search-input-${part}`;
      await app.press(`id:${id}-clear`);
      expect(searches(app, id)).toEqual([""]);
      expect(app.value(`id:${id}-input`)).toBe("");
      expect(app.count(`id:${id}-clear`)).toBe(1);
    }
  });

  for (const key of ["enter", "space"]) {
    test(`Tab reaches Clear search and ${key} clears the query once`, async () => {
      const app = await openSearch();
      await app.type(liveInput, "query");
      await app.wait(100);
      await app.keyboard.press("tab");
      await app.keyboard.press(key);
      expect(searches(app, live)).toEqual(["query", ""]);
      expect(app.value(liveInput)).toBe("");
      expect(app.count(liveClear)).toBe(0);
    });
  }
});
