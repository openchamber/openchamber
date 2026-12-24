import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { snippetAutocompleteStates } from "../../src/ui/snippet-autocomplete.states";
import reactDark from "../../units/snippet-autocomplete/react.dark.layout.json";
import reactLight from "../../units/snippet-autocomplete/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";
import { expectReactText } from "../helpers/react-text";

const states = [...snippetAutocompleteStates];
type App = Awaited<ReturnType<typeof openUnit>>;
const selected = (app: App, selector: string) => app.accessibility(selector)?.selected;

describe("SnippetAutocomplete", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("snippet-autocomplete", { colorScheme: scheme });
      let compared = 0;
      for (const { id } of states) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) continue;
        compared += 1;
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height, fill: expected.background,
        });
      }
      expect(compared).toBe(states.length);
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("snippet-autocomplete");
    // The source label is in capitals by style only.
    const texts = app.texts().map((text) => (text === "USER" || text === "PROJECT" ? text.toLowerCase() : text));
    for (const node of reactLight.nodes) if (node.text) expectReactText(texts, node.text);
  });

  test("a new name in a draft offers to save the draft first, and Enter on the row an arrow chose opens the dialog", async () => {
    const app = await openUnit("snippet-autocomplete");
    const texts = app.texts();
    expect(texts).toContain("Save draft as #ship-it");
    expect(texts).toContain("Create #ship-it");
    const save = app.layout("id:snippet-autocomplete-save-draft-action-save-draft");
    const create = app.layout("id:snippet-autocomplete-save-draft-action-create");
    expect((save?.y ?? 0) < (create?.y ?? 0)).toBe(true);
    await app.press("id:snippet-autocomplete-save-draft-key-ArrowDown");
    await app.press("id:snippet-autocomplete-save-draft-key-Enter");
    expect(probeCount(app, "quick-create:snippet-autocomplete-save-draft:ship-it:Run the CI and push")).toBe(1);
    expect(probeCount(app, "draft-saved:snippet-autocomplete-save-draft:ship-it")).toBe(1);
    expect(probeCount(app, "close:snippet-autocomplete-save-draft")).toBe(1);
  });

  test("a name a snippet answers to offers no create row, and Enter picks the match by its alias", async () => {
    const app = await openUnit("snippet-autocomplete");
    expect(app.texts()).not.toContain("Create #ship");
    expect(app.count("id:snippet-autocomplete-alias-action-new")).toBe(1);
    await app.press("id:snippet-autocomplete-alias-key-Enter");
    expect(probeCount(app, "select:snippet-autocomplete-alias:fix-pr:ship")).toBe(1);
    expect(probeCount(app, "quick-create:snippet-autocomplete-alias::")).toBe(0);
  });

  test("an empty draft offers only to create the typed name", async () => {
    const app = await openUnit("snippet-autocomplete");
    expect(app.count("id:snippet-autocomplete-create-action-create")).toBe(1);
    expect(app.count("id:snippet-autocomplete-create-action-save-draft")).toBe(0);
    expect(app.shows("id:snippet-autocomplete-create-empty")).toBe(true);
  });

  test("Enter closes a list without a match instead of creating a snippet", async () => {
    const app = await openUnit("snippet-autocomplete");
    await app.press("id:snippet-autocomplete-save-draft-key-Enter");
    expect(probeCount(app, "close:snippet-autocomplete-save-draft")).toBe(1);
    expect(app.storage()[PROBE_KEY] ?? "").not.toContain("quick-create:snippet-autocomplete-save-draft");
  });

  test("an invalid name offers only 'Add new snippet'", async () => {
    const app = await openUnit("snippet-autocomplete");
    expect(app.count("id:snippet-autocomplete-invalid-name-action-new")).toBe(1);
    expect(app.count("id:snippet-autocomplete-invalid-name-action-create")).toBe(0);
  });

  test("project snippets sort first, then by name; the first snippet is selected", async () => {
    const app = await openUnit("snippet-autocomplete");
    expect(app.texts()).toContain("#release-notes");
    const first = app.layout("id:snippet-autocomplete-all-snippet-0");
    const second = app.layout("id:snippet-autocomplete-all-snippet-1");
    expect((first?.y ?? 0) < (second?.y ?? 0)).toBe(true);
    expect(selected(app, "id:snippet-autocomplete-all-snippet-0")).toBe(true);
    expect(selected(app, "id:snippet-autocomplete-all-action-new")).toBe(false);
  });

  test("arrow keys move through actions and snippets and wrap", async () => {
    const app = await openUnit("snippet-autocomplete");
    await app.press("id:snippet-autocomplete-all-key-ArrowUp");
    expect(selected(app, "id:snippet-autocomplete-all-action-new")).toBe(true);
    await app.press("id:snippet-autocomplete-all-key-ArrowUp");
    expect(selected(app, "id:snippet-autocomplete-all-snippet-9")).toBe(true);
    await app.press("id:snippet-autocomplete-all-key-ArrowDown");
    expect(selected(app, "id:snippet-autocomplete-all-action-new")).toBe(true);
    await app.press("id:snippet-autocomplete-all-key-Tab");
    expect(probeCount(app, "quick-create:snippet-autocomplete-all::")).toBe(1);
  });

  test("Escape closes; hover selects; a press picks by name", async () => {
    const app = await openUnit("snippet-autocomplete");
    await app.press("id:snippet-autocomplete-all-key-Escape");
    expect(probeCount(app, "close:snippet-autocomplete-all")).toBe(1);
    await app.hover("id:snippet-autocomplete-filtered-snippet-0");
    expect(selected(app, "id:snippet-autocomplete-filtered-snippet-0")).toBe(true);
    await app.press("id:snippet-autocomplete-filtered-snippet-0");
    expect(probeCount(app, "select:snippet-autocomplete-filtered:fix-pr:fix-pr")).toBe(1);
  });

  test("the snippets load once on open, and the footer shows the keys on desktop only", async () => {
    const app = await openUnit("snippet-autocomplete");
    expect(probeCount(app, "load:snippet-autocomplete-all")).toBe(1);
    expect(app.shows("id:snippet-autocomplete-all-footer")).toBe(true);
    const mobile = await openUnit("snippet-autocomplete-mobile");
    expect(mobile.count("id:snippet-autocomplete-mobile-footer")).toBe(0);
  });

  test("the list is at most 256 points tall, or the given max height", async () => {
    const app = await openUnit("snippet-autocomplete");
    expect(app.layout("id:snippet-autocomplete-all")?.height).toBe(256);
    expect(app.layout("id:snippet-autocomplete-max-height")?.height).toBe(120);
  });
});
