import type { InlineCommentDraft, InlineCommentDraftTarget, InlineCommentSource } from "@/stores/useInlineCommentDraftStore";

export type ComposerContextRowsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  target: InlineCommentDraftTarget | null;
  drafts: InlineCommentDraft[];
  isMobile: boolean;
  surfaceActive: boolean;
};

export const SCREENSHOT_FILE = "annotation-1.png";

export const ATTACHED_FILES = [{ id: "file-annotation-1", filename: SCREENSHOT_FILE }];

export const OPENABLE_SOURCES: readonly InlineCommentSource[] = ["diff", "file", "file-quote"];

type DraftFields = Pick<InlineCommentDraft, "id" | "source" | "fileLabel" | "startLine" | "endLine" | "code" | "text">
  & Partial<Pick<InlineCommentDraft, "anchor" | "composing" | "screenshot" | "language">>;

const draft = (sessionKey: string, fields: DraftFields, index: number): InlineCommentDraft => ({
  sessionKey,
  language: "typescript",
  createdAt: 1_760_000_000_000 + index,
  ...fields,
});

const targetFor = (name: string): InlineCommentDraftTarget => ({ directory: `/fixture/context-rows/${name}`, sessionKey: `ses_${name}` });

const baseFields: DraftFields[] = [
  {
    id: "diff",
    source: "diff",
    fileLabel: "packages/ui/src/lib/session.ts",
    startLine: 12,
    endLine: 18,
    code: "const cached = readCache(sessionId);\nif (!cached) return null;",
    text: "Why not reuse the cached value here?",
  },
  {
    id: "quote",
    source: "file-quote",
    fileLabel: "docs/guide.md",
    startLine: 3,
    endLine: 3,
    code: "Run the setup script once per checkout.",
    text: "",
  },
  {
    id: "terminal",
    source: "terminal",
    fileLabel: "Terminal 1",
    startLine: 4,
    endLine: 9,
    code: "$ bun test\n3 pass\n1 fail",
    text: "",
  },
  {
    id: "chat",
    source: "chat-quote",
    fileLabel: "msg_reply",
    startLine: 0,
    endLine: 0,
    code: "Use the shared helper instead of a local copy.",
    anchor: { text: "Use the shared helper instead of a local copy.", prefix: "I would say: ", suffix: " Then the tests", start: 13 },
    text: "Agreed, and drop the copy.",
  },
];

const foldedFields: DraftFields[] = [
  ...baseFields,
  {
    id: "pr-comment",
    source: "pr-comment",
    fileLabel: "#128",
    startLine: 0,
    endLine: 0,
    code: "Please split this function in two.",
    text: "Done in the next commit.",
  },
  {
    id: "pr-check",
    source: "pr-check",
    fileLabel: "lint",
    startLine: 0,
    endLine: 0,
    code: "error: unused variable 'cached'",
    text: "",
  },
];

const sourceFields: DraftFields[] = [
  {
    id: "whole-file",
    source: "file",
    fileLabel: "packages/ui/src/lib/session.ts",
    startLine: 0,
    endLine: 0,
    code: "",
    text: "Split this file before it grows further.",
  },
  {
    id: "selection",
    source: "file-quote",
    fileLabel: "docs/guide.md",
    startLine: 0,
    endLine: 0,
    code: "Run the setup script once per checkout.",
    text: "",
  },
  {
    id: "plan",
    source: "plan",
    fileLabel: "plans/release.md",
    startLine: 7,
    endLine: 7,
    code: "- Tag the commit",
    text: "Tag after the notes are reviewed.",
  },
  {
    id: "loose-quote",
    source: "chat-quote",
    fileLabel: "",
    startLine: 0,
    endLine: 0,
    code: "Keep the reply short.",
    text: "",
  },
];

const withTarget = (name: string, fields: DraftFields[]) => {
  const target = targetFor(name);
  return { target, drafts: fields.map((entry, index) => draft(target.sessionKey, entry, index)) };
};

export const composerContextRowsStates: readonly ComposerContextRowsState[] = [
  { id: "composer-context-rows-base", width: 480, direction: "ltr", isMobile: false, surfaceActive: false, ...withTarget("base", baseFields) },
  { id: "composer-context-rows-folded", width: 480, direction: "ltr", isMobile: false, surfaceActive: false, ...withTarget("folded", foldedFields) },
  {
    id: "composer-context-rows-composing",
    width: 480,
    direction: "ltr",
    isMobile: false,
    surfaceActive: true,
    ...withTarget("composing", [
      baseFields[1],
      {
        id: "composing",
        source: "diff",
        fileLabel: "packages/ui/src/lib/session.ts",
        startLine: 40,
        endLine: 40,
        code: "return cached ?? load(sessionId);",
        text: "Draft in progress",
        composing: true,
      },
    ]),
  },
  { id: "composer-context-rows-sources", width: 480, direction: "ltr", isMobile: false, surfaceActive: false, ...withTarget("sources", sourceFields) },
  { id: "composer-context-rows-mobile", width: 360, direction: "ltr", isMobile: true, surfaceActive: false, ...withTarget("mobile", baseFields) },
  {
    id: "composer-context-rows-screenshot",
    width: 480,
    direction: "ltr",
    isMobile: false,
    surfaceActive: false,
    ...withTarget("screenshot", [
      {
        id: "annotation",
        source: "preview-annotation",
        fileLabel: "localhost:5173/settings",
        startLine: 0,
        endLine: 0,
        code: "Page: localhost:5173/settings\n- Text: Save changes\nScreenshot: attached",
        text: "The button overlaps the header",
        screenshot: SCREENSHOT_FILE,
      },
    ]),
  },
  {
    id: "composer-context-rows-long",
    width: 480,
    direction: "ltr",
    isMobile: false,
    surfaceActive: false,
    ...withTarget("long", [
      {
        id: "long-diff",
        source: "diff",
        fileLabel: "packages/ui/src/components/sections/agents/a-very-long-component-file-name-that-keeps-going.tsx",
        startLine: 120,
        endLine: 164,
        code: "export const value = compute();",
        text: "Цей коментар навмисно довгий, щоб перевірити, як рядок обрізає текст наприкінці, коли він не вміщується в одну лінію",
      },
      {
        id: "long-quote",
        source: "file-quote",
        fileLabel: "docs/الدليل.md",
        startLine: 1,
        endLine: 2,
        code: "هذا نص عربي طويل يُستخدم لاختبار اتجاه السطر",
        text: "تعليق قصير",
      },
    ]),
  },
  { id: "composer-context-rows-narrow", width: 240, direction: "ltr", isMobile: false, surfaceActive: false, ...withTarget("narrow", baseFields) },
  { id: "composer-context-rows-rtl", width: 480, direction: "rtl", isMobile: false, surfaceActive: false, ...withTarget("rtl", baseFields) },
  { id: "composer-context-rows-empty", width: 480, direction: "ltr", isMobile: false, surfaceActive: false, target: null, drafts: [] },
];
