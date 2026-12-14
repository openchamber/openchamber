import { describe, expect, test } from "nsh/test";
import type { Modifiers } from "nsh";

import {
  isMarkdownDocumentReference,
  markdownHeadingSlug,
  openMarkdownDocumentLink,
  resolveMarkdownDocumentReference,
  type MarkdownDocumentHeading,
} from "../../../../../../src/ported/components/views/files/previews/useMarkdownLocalAssets";

const NONE: Modifiers = { control: false, alt: false, shift: false, platform: false, altGraph: false };

describe("document Markdown links", () => {
  test("document references are relative paths, not fragments, schemes or protocol-relative addresses", () => {
    expect(isMarkdownDocumentReference("data.csv")).toBe(true);
    expect(isMarkdownDocumentReference("../assets/flow.png")).toBe(true);
    expect(isMarkdownDocumentReference("#next")).toBe(false);
    expect(isMarkdownDocumentReference("//cdn.test/x.png")).toBe(false);
    expect(isMarkdownDocumentReference("https://example.test")).toBe(false);
    expect(isMarkdownDocumentReference("mailto:a@b.test")).toBe(false);
    expect(isMarkdownDocumentReference("   ")).toBe(false);
  });

  test("a reference resolves beside the document, decoded and without its query or fragment", () => {
    expect(resolveMarkdownDocumentReference("/repo/docs/readme.md", "data%20file.csv?download#section")).toBe("/repo/docs/data file.csv");
    expect(resolveMarkdownDocumentReference("/home/user/plans/plan.md", "../assets/flow.png")).toBe("/home/user/assets/flow.png");
    expect(resolveMarkdownDocumentReference("/repo/docs/readme.md", "bad%E0.md")).toBe("/repo/docs/bad%E0.md");
  });

  test("document links open sibling files and reveal fragments within their own preview only", () => {
    const opened: string[] = [];
    const revealed: string[] = [];
    const assets = { filePath: "/repo/docs/readme.md", workspaceRoot: "/repo", colorScheme: "light" as const, onOpenFile: (path: string) => { opened.push(path); } };
    const own: MarkdownDocumentHeading[] = [{ text: "Next steps!", reveal: () => { revealed.push("own"); } }];
    const press = (url: string, modifiers: Modifiers = NONE) => openMarkdownDocumentLink({ url, modifiers, headings: () => own }, assets);
    expect(press("data%20file.csv?download#section")).toBe(true);
    expect(press("#next-steps")).toBe(true);
    expect(press("https://example.test")).toBe(false);
    expect(press("data%20file.csv", { ...NONE, control: true })).toBe(false);
    expect(press("data%20file.csv", { ...NONE, platform: true })).toBe(false);
    expect(opened).toEqual(["/repo/docs/data file.csv"]);
    expect(revealed).toEqual(["own"]);
  });

  test("a fragment matches a heading's id before its slug, and an unknown one is still handled", () => {
    const revealed: string[] = [];
    const assets = { filePath: "/r/a.md", workspaceRoot: "/r", colorScheme: "dark" as const, onOpenFile: () => {} };
    const headings = () => [
      { id: "intro", text: "Something else", reveal: () => { revealed.push("by-id"); } },
      { text: "Intro", reveal: () => { revealed.push("by-slug"); } },
    ];
    expect(openMarkdownDocumentLink({ url: "#intro", modifiers: NONE, headings }, assets)).toBe(true);
    expect(openMarkdownDocumentLink({ url: "#missing", modifiers: NONE, headings }, assets)).toBe(true);
    expect(revealed).toEqual(["by-id"]);
    expect(markdownHeadingSlug("  Über uns: 2.0 ")).toBe("über-uns-20");
  });

  test("without document ownership, a prevented press or a secondary button, the link is not handled", () => {
    const assets = { filePath: "/r/a.md", workspaceRoot: "/r", colorScheme: "dark" as const, onOpenFile: () => { throw new Error("opened"); } };
    expect(openMarkdownDocumentLink({ url: "b.md", modifiers: NONE }, undefined)).toBe(false);
    expect(openMarkdownDocumentLink({ url: "b.md", modifiers: NONE, defaultPrevented: true }, assets)).toBe(false);
    expect(openMarkdownDocumentLink({ url: "b.md", modifiers: NONE, button: 1 }, assets)).toBe(false);
  });
});
