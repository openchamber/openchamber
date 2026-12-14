export type MarkdownContentState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { content: string; className?: string };
};

const longText = "La revisión del documento incluye el historial de cambios, los pasos para reproducir el resultado y las notas para la próxima entrega.";

export const markdownColumns: readonly (readonly MarkdownContentState[])[] = [
  [
    { id: "markdown-base", width: 360, direction: "ltr", props: { content: "A shared report.\n\nA second paragraph." } },
    { id: "markdown-empty", width: 360, direction: "ltr", props: { content: "" } },
    { id: "markdown-whitespace", width: 360, direction: "ltr", props: { content: " \n\n\t" } },
    { id: "markdown-inline", width: 360, direction: "ltr", props: { content: "**Strong**, *emphasis*, `a~b`, and ~~removed~~." } },
    { id: "markdown-breaks", width: 360, direction: "ltr", props: { content: "One line\nwith a soft break.  \nHard break." } },
    { id: "markdown-table", width: 360, direction: "ltr", props: { content: "| Path | Formatting |\n| --- | --- |\n| ~/a/~ b | ~~Removed~~ |" } },
    { id: "markdown-aligned-table", width: 360, direction: "ltr", props: { content: "| Left | Middle | Right |\n| :--- | :----: | ----: |\n| A | B | C |\n| Four | Five | Six |" } },
    { id: "markdown-task-list", width: 360, direction: "ltr", props: { content: "- [x] Reviewed\n- [ ] Follow-up" } },
    { id: "markdown-lists", width: 360, direction: "ltr", props: { content: "3. First item\n   - Nested item\n4. Second item" } },
  ],
  [
    { id: "markdown-headings", width: 352, direction: "ltr", props: { content: "# Heading one\n\n## Heading two\n\n### Heading three\n\n#### Heading four\n\n##### Heading five\n\n###### Heading six" } },
    { id: "markdown-quote-rule", width: 352, direction: "ltr", props: { content: "> A quoted passage.\n\n---\n\nOrdinary prose." } },
    { id: "markdown-code", width: 352, direction: "ltr", props: { content: "```text noLineNumbers\n~literal~\n~/a\n```" } },
    { id: "markdown-numbered-code", width: 352, direction: "ltr", props: { content: "```text startLine=4\nfirst\nsecond\n```" } },
    { id: "markdown-class-name", width: 352, direction: "ltr", props: { content: "Inset report.", className: "rounded-md bg-muted/30 p-2" } },
  ],
  [
    { id: "markdown-links", width: 256, direction: "ltr", props: { content: "[Read the report](https://example.com/report)\n\n[Go to the notes](#notes)" } },
    { id: "markdown-narrow", width: 160, direction: "ltr", props: { content: longText } },
    { id: "markdown-long", width: 256, direction: "ltr", props: { content: longText } },
    { id: "markdown-rtl", width: 256, direction: "rtl", props: { content: "يتضمن التقرير سجل التغييرات وملاحظات الإصدار القادم.\n\nA left-to-right paragraph." } },
    { id: "markdown-image", width: 256, direction: "ltr", props: { content: "![Diagram](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==)" } },
    { id: "markdown-image-error", width: 256, direction: "ltr", props: { content: "![Missing diagram](data:image/png;base64,AA==)" } },
    { id: "markdown-no-math-alert", width: 256, direction: "ltr", props: { content: "$x + y$\n\n> [!NOTE]\n> A plain quote." } },
    { id: "markdown-disclosure", width: 256, direction: "ltr", props: { content: "<details><summary>Review notes</summary>\n<p>Additional context.</p>\n</details>" } },
    { id: "markdown-disclosure-open", width: 256, direction: "ltr", props: { content: "<details open><summary>Summary</summary>\n<p>Visible notes.</p>\n</details>" } },
    { id: "markdown-footnotes", width: 256, direction: "ltr", props: { content: "See the source.[^report]\n\n[^report]: Published report." } },
  ],
  [
    { id: "markdown-code-scroll", width: 210, direction: "ltr", props: {
      content: `\`\`\`text noLineNumbers\n${Array.from({ length: 28 }, () => "Log entry").join("\n")}\nLast line\n\`\`\``,
    } },
  ],
];

export const markdownStates = markdownColumns.flat();
