import type { MarkdownSvgProps } from "./markdown-svg";

export type MarkdownSvgState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<MarkdownSvgProps, "code" | "isIncomplete" | "language" | "meta">;
  outcome: "image" | "failed";
};

const diagram = `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="48" viewBox="0 0 192 48">
  <rect x="4" y="4" width="184" height="40" rx="8" fill="#dbedfb"/>
  <text x="12" y="29" font-family="sans-serif" font-size="16">a&amp;b &lt; c</text>
</svg>`;

const arabic = `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="48" viewBox="0 0 280 48">
  <rect x="4" y="4" width="272" height="40" rx="8" fill="#dbedfb"/>
  <text x="266" y="29" direction="rtl" text-anchor="start" font-family="sans-serif" font-size="16">مخطط توضيحي لمراحل العمل في المشروع</text>
</svg>`;

export const markdownSvgStates: readonly MarkdownSvgState[] = [
  { id: "markdown-svg-base", width: 320, direction: "ltr", props: { code: diagram, language: "svg", isIncomplete: false }, outcome: "image" },
  { id: "markdown-svg-narrow", width: 160, direction: "ltr", props: { code: diagram, language: "svg", isIncomplete: false }, outcome: "image" },
  { id: "markdown-svg-rtl", width: 320, direction: "rtl", props: { code: arabic, language: "svg", isIncomplete: false }, outcome: "image" },
  { id: "markdown-svg-incomplete", width: 320, direction: "ltr", props: { code: diagram, language: "svg", isIncomplete: true, meta: 'title="Diagram"' }, outcome: "image" },
  { id: "markdown-svg-empty-image", width: 320, direction: "ltr", props: { code: '<svg xmlns="http://www.w3.org/2000/svg" width="48" height="24"/>', language: "svg", isIncomplete: false }, outcome: "image" },
  { id: "markdown-svg-empty-source", width: 320, direction: "ltr", props: { code: "", language: "svg", isIncomplete: false }, outcome: "failed" },
  { id: "markdown-svg-malformed", width: 320, direction: "ltr", props: { code: '<svg xmlns="http://www.w3.org/2000/svg"><rect>', language: "svg", isIncomplete: false }, outcome: "failed" },
];
