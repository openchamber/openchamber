import type { MarkdownAlertKind } from "@/components/chat/markdown/remarkAlerts";

import type { MarkdownBlockquoteProps } from "./markdown-blockquote";

type Paragraph = {
  text: string;
  strong?: string;
  dir?: "ltr" | "rtl";
};

type State = {
  name: string;
  paragraphs?: readonly Paragraph[];
  text?: string;
  kind?: MarkdownAlertKind | "unknown";
  alertAttribute?: string;
  dir?: "ltr" | "rtl";
  frameDirection?: "rtl";
  width?: number;
};

function quoteState({ name, paragraphs = [], text, kind, alertAttribute, dir, frameDirection, width }: State) {
  const props: Pick<MarkdownBlockquoteProps, "node" | "dir" | "data-oc-alert"> = {
    "data-oc-alert": alertAttribute,
    node: kind === undefined && paragraphs.length === 0 ? undefined : {
      type: "element",
      tagName: "blockquote",
      properties: kind === undefined ? {} : { dataOcAlert: kind },
      children: paragraphs.map((paragraph) => ({
        type: "element",
        tagName: "p",
        properties: paragraph.dir ? { dir: paragraph.dir } : {},
        children: [{ type: "text", value: paragraph.text }],
      })),
    },
  };
  if (dir !== undefined) props.dir = dir;
  return {
    id: `markdown-blockquote-${name}`,
    width: width ?? 260,
    direction: frameDirection ?? "ltr",
    paragraphs,
    text,
    props,
  } as const;
}

const rows: readonly (readonly State[])[] = [
  [
    { name: "plain", text: "Plain quote" },
    { name: "empty" },
    { name: "unknown", kind: "unknown", text: "[!NOTE] trailing text" },
  ],
  [
    { name: "note", kind: "note", alertAttribute: "note", paragraphs: [{ text: "Read this first." }] },
    { name: "tip", kind: "tip", alertAttribute: "tip", paragraphs: [{ text: "Second" }] },
    { name: "important", kind: "important", alertAttribute: "important" },
  ],
  [
    { name: "warning", kind: "warning", alertAttribute: "warning", paragraphs: [{ text: "Careful ", strong: "now" }, { text: "Check the connection." }] },
    { name: "caution", kind: "caution", alertAttribute: "caution", paragraphs: [{ text: "Keep a backup." }] },
    { name: "narrow", width: 147, paragraphs: [{ text: "Documentation configuration requirements" }] },
  ],
  [
    { name: "rtl", frameDirection: "rtl", dir: "rtl", kind: "note", alertAttribute: "note", paragraphs: [{ text: "שלום", dir: "rtl" }] },
    { name: "auto-rtl", paragraphs: [{ text: "ציטוט קצר" }] },
    { name: "attribute-only", alertAttribute: "warning", text: "Quote with an accent" },
  ],
  [
    { name: "node-only", kind: "tip", paragraphs: [{ text: "Quote without an accent." }] },
  ],
];

export const markdownBlockquoteRows = rows.map((row) => row.map(quoteState));
export const markdownBlockquoteStates = markdownBlockquoteRows.flat();
