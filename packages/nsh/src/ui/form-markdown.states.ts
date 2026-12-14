export type FormMarkdownState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  pending?: true;
  props: {
    content: string;
    size: "meta" | "micro";
    className?: string;
  };
};

export const verbatimQuestion = "Choose **one** from `mode`: [details](https://example.com)";

export const formMarkdownStates: readonly FormMarkdownState[] = [
  { id: "form-markdown-meta", width: 320, direction: "ltr", props: { content: "Keep ~this~ and ~~strike that~~.", size: "meta", className: "text-foreground" } },
  { id: "form-markdown-micro", width: 320, direction: "ltr", props: { content: "These options apply to the current project.", size: "micro", className: "mb-1 text-muted-foreground" } },
  { id: "form-markdown-empty", width: 320, direction: "ltr", props: { content: "", size: "meta" } },
  { id: "form-markdown-narrow", width: 160, direction: "ltr", props: { content: "Choose how changes are saved when this project is open on another device.", size: "micro" } },
  { id: "form-markdown-rtl", width: 230, direction: "rtl", props: { content: "اختر كيفية حفظ التغييرات عندما يكون هذا المشروع مفتوحًا على جهاز آخر.", size: "micro" } },
  { id: "form-markdown-pending-verbatim", width: 420, direction: "ltr", pending: true, props: { content: verbatimQuestion, size: "meta" } },
  { id: "form-markdown-pending-meta", width: 320, direction: "ltr", pending: true, props: { content: "Meta", size: "meta", className: "font-medium text-foreground" } },
  { id: "form-markdown-pending-micro", width: 320, direction: "ltr", pending: true, props: { content: "Micro", size: "micro", className: "text-muted-foreground" } },
  { id: "form-markdown-pending-multiline", width: 160, direction: "ltr", pending: true, props: { content: "First line\n  Indented line", size: "micro" } },
  { id: "form-markdown-pending-empty", width: 320, direction: "ltr", pending: true, props: { content: "", size: "meta" } },
];
