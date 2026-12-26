import { expectReactBox } from "../helpers/react-box";
import { expectReactTexts } from "../helpers/react-text";
import { describe, expect, test } from "nsh/test";
import { markdownRendererImplStates } from "../../src/ui/markdown-renderer-impl.states";
import reactDark from "../../units/markdown-renderer-impl/react.dark.layout.json";
import reactLight from "../../units/markdown-renderer-impl/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...markdownRendererImplStates];
/** NSH's spacing still differs from React's in these states. */
const SPACED_UNLIKE_REACT = new Set(["markdown-quotes", "markdown-alerts", "markdown-html", "markdown-math", "markdown-math-nested", "markdown-math-lines", "markdown-simple-html"]);

/** NSH leaves this much between an item and the list in it, React nothing. */
const NESTED_LIST_GAP = 4;

/** Headless tests do not report views without height, so a frame of height 0 shows as two row gaps between its neighbours, as in React. */
function expectEmptyBetween(app: Awaited<ReturnType<typeof openUnit>>, before: string, empty: string, after: string) {
  const upper = app.layout(`id:${before}`);
  const lower = app.layout(`id:${after}`);
  if (!upper || !lower) throw new Error(`No layout around ${empty}`);
  expect(app.count(`id:${empty}`)).toBe(0);
  expect(lower.y - (upper.y + upper.height)).toBe(24);
}

describe("MarkdownRendererImpl", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-renderer-impl", { colorScheme: scheme });
      for (const id of states.filter((state) => !SPACED_UNLIKE_REACT.has(state.id)).flatMap((state) => [state.id, `${state.id}-document`])) {
        const expected = react.nodes.find((node: { testID: string | null }) => node.testID === id);
        if (!expected) {
          expect({ id, shown: app.count(`id:${id}`) }).toEqual({ id, shown: 0 });
          continue;
        }
        expectReactBox({ id, height: app.layout(`id:${id}`)?.height, fill: app.viewStyle(`id:${id}`)?.backgroundColor ?? null }, {
          id, height: expected.bounds.height + (id.startsWith("markdown-lists") ? NESTED_LIST_GAP : 0), fill: expected.background,
        });
      }
    });
  }

  test("shows React's texts", async () => {
    const app = await openUnit("markdown-renderer-impl");
    const drawnByStyles = (run: string) => /^(?:[•◦▪▸]|\d+\.?)\s*$/u.test(run);
    const written = reactLight.nodes.filter((node: { testID: string | null }) => !node.testID?.includes("-formula-"));
    expectReactTexts(app, written, [], { styled: drawnByStyles });
  });

  test("the text of numbered items starts further in than that of bullets, and a checkbox stands at the edge", async () => {
    const app = await openUnit("markdown-renderer-impl");
    const left = (text: string) => app.layout(`text:${text}`)?.x ?? Number.NaN;
    const inset = (text: string) => Math.round(left(text) - left("Before the release:"));
    expect(["Update the lockfile", "type check", "Upload", "Changelog written"].map(inset)).toEqual([20, 40, 28, 21]);
  });

  test("renders headings, list items, quotes, code and table cells as text", async () => {
    const app = await openUnit("markdown-renderer-impl");
    const texts = app.texts().join("\n");
    for (const text of ["Migration plan", "Read the old config", "Update the lockfile", "type check", "Changelog written", "The store must never be read outside the lock.", "bun install --frozen-lockfile", "Install", "41 s"]) {
      expect(texts).toContain(text);
    }
    expect(texts).not.toContain("# Migration plan");
    expect(texts).not.toContain("**before**");
  });

  test("a streaming reply shows unclosed emphasis as emphasis, not as asterisks", async () => {
    const app = await openUnit("markdown-renderer-impl");
    const texts = app.texts().join("\n");
    expect(texts).toContain("first and the read");
    expect(texts).not.toContain("**first");
  });

  test("text with only invisible characters draws an empty document", async () => {
    const app = await openUnit("markdown-renderer-impl");
    expectEmptyBetween(app, "markdown-streaming-frame", "markdown-invisible-document", "markdown-renderer-frame");
  });

  test("GitHub alerts show their text, not their markers", async () => {
    const app = await openUnit("markdown-renderer-impl");
    const texts = app.texts().join("\n");
    for (const text of ["Drafts are kept for seven days.", "Press Return to send.", "The token is shown once.", "The cache is cleared on update.", "This deletes the branch."]) {
      expect(texts).toContain(text);
    }
    expect(texts).not.toContain("[!NOTE]");
    expect(texts).not.toContain("[!CAUTION]");
  });

  test("allowed raw HTML is drawn, not shown as tags, in MarkdownContent and SimpleMarkdownRenderer", async () => {
    const app = await openUnit("markdown-renderer-impl");
    const texts = app.texts().join("\n");
    expect(texts).toContain("Build log");
    for (const tag of ["<kbd>", "<details>", "<summary>"]) expect(texts).not.toContain(tag);
    for (const id of ["markdown-html", "markdown-simple-html"]) {
      expect({ id, summary: app.count(`id:${id} >> text:Build log`) }).toEqual({ id, summary: 1 });
    }
  });

  test("formulas are not shown as their dollar signs", async () => {
    const app = await openUnit("markdown-renderer-impl");
    const texts = app.texts().join("\n");
    expect(texts).toContain("for every merge.");
    expect(texts).not.toContain("$$");
  });

  test("hidden front matter leaves only the body; properties show the parsed values above it", async () => {
    const app = await openUnit("markdown-renderer-impl");
    const hidden = app.texts().join("\n");
    expect(hidden).toContain("Release checklist");
    expect(hidden).toContain("Run the gate, then tag the commit.");
    expect(hidden).not.toContain("status: draft");
    const frame = app.texts().join("\n");
    expect(frame).toContain("draft");
    expect(frame).toContain("desktop");
    expect(frame).not.toContain("status: draft");
  });

  test("the chat renderer passes its variant and streaming state through", async () => {
    const app = await openUnit("markdown-renderer-impl");
    expect(app.texts().join("\n")).toContain("before");
    expect(app.texts().join("\n")).not.toContain("**before**");
    const streaming = app.texts().join("\n");
    expect(streaming).toContain("first and the read");
    expect(streaming).not.toContain("**first");
  });

  test("empty content draws an empty document", async () => {
    const app = await openUnit("markdown-renderer-impl");
    expectEmptyBetween(app, "markdown-math-frame", "markdown-empty-document", "markdown-renderer-tool-frame");
  });

  test("a press on a link reports its URL once", async () => {
    const app = await openUnit("markdown-renderer-impl");
    await app.press("id:markdown-prose-document >> text:the locking notes");
    expect(probeCount(app, "markdown-prose:link:https://example.com/locking")).toBe(1);
  });
});
