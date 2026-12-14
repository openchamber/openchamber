export type RenderFileMarkdownPreviewState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  path: string | null;
  content: string;
};

const readme = [
  "---",
  "title: Release checklist",
  "owner: docs",
  "---",
  "",
  "# Release checklist",
  "",
  "Run the **gate** before tagging, then push the tag.",
  "",
  "- Update the changelog",
  "- Tag the release",
  "",
  "| Step | Owner |",
  "| --- | --- |",
  "| Gate | CI |",
  "| Tag | Maintainer |",
].join("\n");

const large = `# Large file\n\n${"A long paragraph of plain text repeated to pass the preview limit. ".repeat(8000)}`;

export const renderFileMarkdownPreviewStates: readonly RenderFileMarkdownPreviewState[] = [
  { id: "render-file-markdown-preview-base", width: 640, height: 480, direction: "ltr", path: "docs/RELEASE.md", content: readme },
  { id: "render-file-markdown-preview-large", width: 640, height: 240, direction: "ltr", path: "docs/LARGE.md", content: large },
  { id: "render-file-markdown-preview-none", width: 640, height: 120, direction: "ltr", path: null, content: readme },
  { id: "render-file-markdown-preview-rtl", width: 360, height: 360, direction: "rtl", path: "docs/README.ar.md", content: "# دليل الإصدار\n\nشغّل البوابة قبل وضع الوسم." },
];
