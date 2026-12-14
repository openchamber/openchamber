import type { PreviewHeading } from "./markdown-preview-outline";

export const markdownPreviewOutlineHeadings = [
  { level: 2, text: "Install" },
  { level: 3, text: "From source" },
  { level: 4, text: "Building the native helpers on a machine without a prebuilt toolchain" },
  { level: 2, text: "Usage" },
] satisfies PreviewHeading[];

const rtlHeadings = [
  { level: 2, text: "התקנה" },
  { level: 3, text: "מקוד המקור" },
  { level: 4, text: "בניית כלי העזר המקומיים במחשב ללא סביבת בנייה מוכנה מראש" },
  { level: 2, text: "שימוש" },
] satisfies PreviewHeading[];

export const lateOutlineHeadings = [
  { level: 2, text: "Late" },
  { level: 3, text: "From a windowed block" },
] satisfies PreviewHeading[];

export type MarkdownPreviewOutlineState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: {
    open: boolean;
    headings?: readonly PreviewHeading[];
  };
};

export const markdownPreviewOutlineStates: readonly MarkdownPreviewOutlineState[] = [
  { id: "markdown-preview-outline-closed", width: 360, height: 16, direction: "ltr", props: { open: false, headings: markdownPreviewOutlineHeadings } },
  { id: "markdown-preview-outline-empty", width: 360, height: 96, direction: "ltr", props: { open: true } },
  { id: "markdown-preview-outline-narrow", width: 220, height: 152, direction: "ltr", props: { open: true, headings: markdownPreviewOutlineHeadings } },
  { id: "markdown-preview-outline-rtl", width: 512, height: 152, direction: "rtl", props: { open: true, headings: rtlHeadings } },
  { id: "markdown-preview-outline-late", width: 360, height: 140, direction: "ltr", props: { open: true } },
  { id: "markdown-preview-outline-open", width: 512, height: 160, direction: "ltr", props: { open: true, headings: markdownPreviewOutlineHeadings } },
];
