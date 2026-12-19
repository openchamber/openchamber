import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";
import type { App } from "nsh/test";

import { gitDiffFindBarButtons, gitDiffFindBarStates } from "../../src/ui/git-diff-find-bar.states";
import reactDark from "../../units/git-diff-find-bar/react.dark.layout.json";
import reactLight from "../../units/git-diff-find-bar/react.light.layout.json";
import { headless, openUnit, probeCount } from "../helpers/open-unit";

const unit = "git-diff-find-bar";
const placeholder = "Rechercher dans les modifications";
const noMatches = "Aucune correspondance";
const buttonLabels = {
  previous: "Correspondance précédente",
  next: "Correspondance suivante",
  close: "Fermer la recherche",
};
const bar = (state: string) => `id:${unit}-${state}`;
const part = (state: string, name: string) => `${bar(state)}-${name}`;
const count = (app: App, state: string) => app.accessibility(part(state, "count"))?.name;
const calls = (app: App, state: string, action: string) => probeCount(app, `${unit}-${state}:${action}`);

async function openFixture(colorScheme: "light" | "dark" = "light") {
  const app = await openUnit(unit, { colorScheme });
  await app.waitFor(part("base", "input"));
  return app;
}

describe("GitDiffFindBar", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openFixture(scheme);
      for (const { id, props } of gitDiffFindBarStates) {
        expect(app.count(`id:${id}-frame`)).toBe(1);
        const nodes = react.nodes.filter((node: { testID: string | null }) => node.testID === id);
        const shown = props.find.isOpen ? 1 : 0;
        expect(nodes).toHaveLength(shown);
        expect(app.count(`id:${id}`)).toBe(shown);
        for (const expected of nodes) {
          expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
            id, height: expected.bounds.height, fill: expected.background,
          });
        }
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openFixture();
    const texts = app.texts();
    const expected = reactLight.nodes.filter((node: { text: string | null }) => node.text);
    expect(expected.length).toBeGreaterThan(0);
    for (const node of expected) expect(texts).toContain(node.text);
  });

  test("forwards the query, current position, loading state and failed files", async () => {
    const app = await openFixture();
    expect(app.value(part("base", "input"))).toBe("needle");
    expect(app.shows(`${bar("base")} >> text:3/5`)).toBe(true);
    expect(count(app, "base")).toBe("3 sur 5");
    expect(app.shows(`${bar("partial")} >> text:1/2+`)).toBe(true);
    expect(count(app, "partial")).toBe("1 sur 2, Lecture des fichiers en cours…");
    expect(count(app, "loading")).toBe("Lecture des fichiers en cours…");
    for (const state of ["empty", "whitespace", "loading"]) {
      expect(app.shows(`${bar(state)} >> text:${noMatches}`)).toBe(false);
      expect(app.shows(`${bar(state)} >> text:0/0`)).toBe(false);
    }
    expect(app.shows(`${bar("no-matches")} >> text:${noMatches}`)).toBe(true);
    expect(app.shows(`${bar("failed")} >> text:Fichiers qui n'ont pas pu être parcourus : 3`)).toBe(true);
    expect(app.shows(part("base", "warning"))).toBe(false);
  });

  test("labels the input and every button and exposes disabled navigation", async () => {
    const app = await openFixture();
    expect(app.accessibility(part("base", "input"))).toMatchObject({ name: placeholder, disabled: false });
    if (!headless(app)) expect(app.accessibility(part("base", "input"))?.role).toBe("textbox");
    for (const button of gitDiffFindBarButtons) {
      expect(app.accessibility(part("base", button))).toMatchObject({ role: "button", name: buttonLabels[button], disabled: false });
      expect(app.accessibility(part("no-matches", button))).toMatchObject({
        role: "button", name: buttonLabels[button], disabled: button !== "close",
      });
    }
    for (const button of ["previous", "next"]) {
      await expect(app.press(part("no-matches", button))).rejects.toMatchObject({ code: "ERR_NSH_TEST_DISABLED" });
      expect(calls(app, "no-matches", button)).toBe(0);
    }
  });

  test("passes the exact edited query back to the owner", async () => {
    const app = await openFixture();
    await app.type(part("empty", "input"), "x");
    expect(app.value(part("empty", "input"))).toBe("x");
    expect(calls(app, "empty", "query:x")).toBe(1);
    expect(app.shows(`${bar("empty")} >> text:${noMatches}`)).toBe(true);
  });

  test("presses navigate once each and Close unmounts the bar", async () => {
    const app = await openFixture();
    await app.press(part("base", "next"));
    expect(count(app, "base")).toBe("4 sur 5");
    expect(calls(app, "base", "next")).toBe(1);
    await app.press(part("base", "previous"));
    expect(count(app, "base")).toBe("3 sur 5");
    expect(calls(app, "base", "previous")).toBe(1);
    await app.press(part("base", "close"));
    expect(app.count(bar("base"))).toBe(0);
    expect(calls(app, "base", "close")).toBe(1);
  });

  test("a focus nonce change routes Enter, Shift+Enter and Escape to the input", async () => {
    const app = await openFixture();
    await app.type(part("empty", "input"), "x");
    await app.press(part("base", "open"));
    await app.keyboard.press("enter");
    expect(count(app, "base")).toBe("4 sur 5");
    expect(calls(app, "base", "next")).toBe(1);
    await app.keyboard.press("shift+enter");
    expect(count(app, "base")).toBe("3 sur 5");
    expect(calls(app, "base", "previous")).toBe(1);
    await app.keyboard.press("escape");
    expect(app.count(bar("base"))).toBe(0);
    expect(calls(app, "base", "close")).toBe(1);
  });

  test("a bumped focus nonce selects the existing query in the native field", async () => {
    const app = await openFixture();
    if (headless(app)) return;
    await app.type(part("empty", "input"), "x");
    await app.press(part("base", "open"));
    await app.keyboard.press("x");
    expect(app.value(part("base", "input"))).toBe("x");
    expect(calls(app, "base", "query:x")).toBe(1);
  });

  test("Tab reaches enabled navigation and skips disabled navigation", async () => {
    const app = await openFixture();
    await app.press(part("base", "open"));
    await app.keyboard.press("tab");
    await app.keyboard.press("enter");
    expect(count(app, "base")).toBe("2 sur 5");
    expect(calls(app, "base", "previous")).toBe(1);
    expect(app.count(bar("closed"))).toBe(0);
    await app.press(part("closed", "open"));
    await app.waitFor(part("closed", "input"));
    expect(app.value(part("closed", "input"))).toBe("needle");
    await app.keyboard.press("enter");
    await app.keyboard.press("shift+enter");
    expect(count(app, "closed")).toBe(noMatches);
    expect(calls(app, "closed", "next")).toBe(1);
    expect(calls(app, "closed", "previous")).toBe(1);
    await app.keyboard.press("tab");
    await app.keyboard.press("space");
    expect(app.count(bar("closed"))).toBe(0);
    expect(calls(app, "closed", "close")).toBe(1);
  });

  test("hover shows each translated action tooltip", async () => {
    const app = await openFixture();
    for (const button of gitDiffFindBarButtons) {
      await app.hover(part("base", button));
      await app.waitFor(part("base", `${button}-tooltip`));
      expect(app.texts()).toContain(buttonLabels[button]);
    }
  });
});
