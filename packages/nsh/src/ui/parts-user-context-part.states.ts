import type { ContextPartPayload } from "@/lib/messages/contextParts";

export type PartsUserContextPartState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  payload: ContextPartPayload;
  collapsed?: boolean;
};

const CODE = "const retries = 3;\nfor (let attempt = 0; attempt < retries; attempt += 1) {\n  await connect();\n}";

const codeComment: ContextPartPayload = {
  kind: "code-comment",
  source: "diff",
  fileLabel: "packages/ui/src/sync/reconnect.ts",
  startLine: 12,
  endLine: 15,
  language: "typescript",
  code: CODE,
  text: "Back off exponentially instead of retrying at once.",
};

const longQuote = Array.from({ length: 8 }, (_, index) => `Line ${index + 1} of a long quoted answer that keeps going.`).join("\n");

export const partsUserContextPartStates: readonly PartsUserContextPartState[] = [
  { id: "parts-user-context-part-code-comment", width: 560, direction: "ltr", payload: codeComment },
  {
    id: "parts-user-context-part-code-line",
    width: 560,
    direction: "ltr",
    payload: { ...codeComment, startLine: 7, endLine: 7, code: "const timeout = 5000;", text: "" },
  },
  {
    id: "parts-user-context-part-whole-file",
    width: 560,
    direction: "ltr",
    payload: { ...codeComment, startLine: 0, endLine: 0, code: "", text: "Split this file in two." },
  },
  { id: "parts-user-context-part-collapsed", width: 560, direction: "ltr", payload: codeComment, collapsed: true },
  {
    id: "parts-user-context-part-terminal",
    width: 560,
    direction: "ltr",
    payload: {
      kind: "terminal",
      terminalId: "term_1",
      terminalLabel: "zsh",
      startLine: 40,
      endLine: 42,
      output: "$ bun test\n3 pass\n1 fail",
    },
  },
  {
    id: "parts-user-context-part-browser",
    width: 560,
    direction: "ltr",
    payload: {
      kind: "browser-annotation",
      pageUrl: "http://localhost:5173/settings",
      prompt: "Page: http://localhost:5173/settings\n- Text: Save changes\nComment: The button is clipped",
      text: "",
    },
  },
  {
    id: "parts-user-context-part-pr-comment",
    width: 560,
    direction: "ltr",
    payload: { kind: "pr-comment", label: "#482 review", body: "Please add a test for the empty state.", text: "Addressed in the next commit." },
  },
  {
    id: "parts-user-context-part-pr-check",
    width: 560,
    direction: "ltr",
    payload: { kind: "pr-check", label: "lint", output: "error: unused variable `attempt`", text: "" },
  },
  {
    id: "parts-user-context-part-file-quote",
    width: 560,
    direction: "ltr",
    payload: { kind: "file-quote", fileLabel: "docs/README.md", quote: "Run bun install first.", text: "Is this still true?" },
  },
  {
    id: "parts-user-context-part-chat-quote",
    width: 560,
    direction: "ltr",
    payload: { kind: "chat-quote", messageId: "msg_1", quote: longQuote, text: "Shorten this part." },
  },
  {
    id: "parts-user-context-part-chat-quote-collapsed",
    width: 560,
    direction: "ltr",
    payload: { kind: "chat-quote", messageId: "msg_3", quote: longQuote, text: "Shorten this part." },
    collapsed: true,
  },
  {
    id: "parts-user-context-part-file-quote-lines",
    width: 560,
    direction: "ltr",
    payload: { kind: "file-quote", fileLabel: "docs/setup/INSTALL.md", startLine: 4, endLine: 9, quote: "bun install\nbun run dev", text: "" },
  },
  {
    id: "parts-user-context-part-browser-comment",
    width: 560,
    direction: "ltr",
    payload: {
      kind: "browser-annotation",
      pageUrl: "http://localhost:5173/",
      prompt: "Page: http://localhost:5173/\nComment: The header overlaps the sidebar",
      text: "Seen on a narrow window.",
    },
  },
  {
    id: "parts-user-context-part-hidden-session",
    width: 560,
    direction: "ltr",
    payload: { kind: "session", sessionId: "ses_1", title: "Earlier work" },
  },
  {
    id: "parts-user-context-part-narrow",
    width: 240,
    direction: "ltr",
    payload: { ...codeComment, text: "A comment long enough to wrap onto several lines in a narrow column." },
  },
  {
    id: "parts-user-context-part-rtl",
    width: 560,
    direction: "rtl",
    payload: { kind: "chat-quote", messageId: "msg_2", quote: "הלולאה מנסה שוב כל שנייה", text: "לקצר את זה" },
  },
];
