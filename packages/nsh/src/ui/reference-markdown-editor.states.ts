export type ReferenceMarkdownEditorPlaceholderKey =
  | "sourceBoard.edit.body"
  | "sourceBoard.comment.edit"
  | "sourceBoard.reply.placeholder"
  | "references.picker.thread.replyPlaceholder";

export type ReferenceMarkdownEditorState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  placeholderKey: ReferenceMarkdownEditorPlaceholderKey;
  labelKey?: "sourceBoard.reply.label" | "sourceBoard.edit.body";
  props: {
    value: string;
    disabled?: boolean;
    autoFocus?: boolean;
    field?: boolean;
  };
};

const MARKDOWN = "First line\n\nA `code` block stays Markdown.";

const LONG_LINE =
  "A reply that runs long enough to wrap across the editor's width, with **bold**, _emphasis_ and a [link](https://example.com) kept as Markdown source.";

const MANY_LINES = Array.from({ length: 16 }, (_, index) => `${index + 1}. Step of the plan`).join("\n");

export const referenceMarkdownEditorStates: readonly ReferenceMarkdownEditorState[] = [
  { id: "reference-markdown-editor-base", width: 320, direction: "ltr", placeholderKey: "sourceBoard.edit.body", labelKey: "sourceBoard.edit.body", props: { value: MARKDOWN } },
  { id: "reference-markdown-editor-empty", width: 320, direction: "ltr", placeholderKey: "sourceBoard.comment.edit", props: { value: "" } },
  { id: "reference-markdown-editor-long", width: 320, direction: "ltr", placeholderKey: "sourceBoard.edit.body", props: { value: LONG_LINE } },
  { id: "reference-markdown-editor-capped", width: 320, direction: "ltr", placeholderKey: "sourceBoard.edit.body", props: { value: MANY_LINES } },
  { id: "reference-markdown-editor-disabled", width: 320, direction: "ltr", placeholderKey: "sourceBoard.edit.body", props: { value: MARKDOWN, disabled: true } },
  { id: "reference-markdown-editor-autofocus", width: 320, direction: "ltr", placeholderKey: "references.picker.thread.replyPlaceholder", props: { value: "Reply draft", autoFocus: true } },
  { id: "reference-markdown-editor-field", width: 320, direction: "ltr", placeholderKey: "sourceBoard.reply.placeholder", labelKey: "sourceBoard.reply.label", props: { value: "", field: true } },
  { id: "reference-markdown-editor-field-value", width: 320, direction: "ltr", placeholderKey: "sourceBoard.reply.placeholder", labelKey: "sourceBoard.reply.label", props: { value: LONG_LINE, field: true } },
  { id: "reference-markdown-editor-field-disabled", width: 320, direction: "ltr", placeholderKey: "sourceBoard.reply.placeholder", labelKey: "sourceBoard.reply.label", props: { value: MARKDOWN, field: true, disabled: true } },
  { id: "reference-markdown-editor-narrow", width: 160, direction: "ltr", placeholderKey: "sourceBoard.reply.placeholder", props: { value: LONG_LINE, field: true } },
  { id: "reference-markdown-editor-rtl", width: 320, direction: "rtl", placeholderKey: "sourceBoard.reply.placeholder", props: { value: "ردّ مكتوب بالعربية مع `code` داخل السطر.", field: true } },
];
