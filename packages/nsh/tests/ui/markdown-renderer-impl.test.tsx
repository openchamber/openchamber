import { expectReactBox } from "../helpers/react-box";
import { describe, expect, test } from "nsh/test";

import { markdownRendererImplStates } from "../../src/ui/markdown-renderer-impl.states";
import reactDark from "../../units/markdown-renderer-impl/react.dark.layout.json";
import reactLight from "../../units/markdown-renderer-impl/react.light.layout.json";
import { openUnit, probeCount } from "../helpers/open-unit";

const states = [...markdownRendererImplStates];

describe("MarkdownRendererImpl", () => {
  for (const [scheme, react] of [["light", reactLight], ["dark", reactDark]] as const) {
    test(`every state is drawn where React draws one, with React's height and fill, ${scheme}`, async () => {
      const app = await openUnit("markdown-renderer-impl", { colorScheme: scheme });
      for (const id of states.flatMap((state) => [state.id, `${state.id}-document`])) {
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
    const app = await openUnit("markdown-renderer-impl");
    const texts = app.texts().join("\n");
    for (const node of reactLight.nodes) if (node.text) expect(texts).toContain(node.text);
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
    expect(app.count("id:markdown-invisible")).toBe(1);
    expect(app.layout("id:markdown-invisible-document")?.height).toBe(0);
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
    expect(app.count("id:markdown-empty")).toBe(1);
    expect(app.layout("id:markdown-empty-document")?.height ?? 0).toBe(0);
  });

  test("a press on a link reports its URL once", async () => {
    const app = await openUnit("markdown-renderer-impl");
    await app.press("id:markdown-prose-document >> text:the locking notes");
    expect(probeCount(app, "markdown-prose:link:https://example.com/locking")).toBe(1);
  });
});
