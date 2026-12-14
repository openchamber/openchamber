import type { MarkdownExportOptions } from "./render-markdown-for-export";

type ExportState = {
  id: `render-markdown-for-export-${string}`;
  direction?: "rtl";
  text: string;
  options: Pick<MarkdownExportOptions, "purpose" | "prompt" | "syntaxStyle" | "width">;
};

export const openUiSource = 'root = Stack([a])\na = Text("Hello block")';
export const mermaidSource = "graph TD\n  A[Start] --> B[End]";
export const codeSource = "const value = 1;\n\n";
export const tildeSource = "~literal~ and ~~deleted~~";
export const openUiMediaSource = 'root = Stack([a])\na = Text("![Nested](https://example.com/image.png?oc_url_token=fixture)")';
export const mediaSource = [
  "![Remote](https://example.com/image.png?oc_url_token=fixture)",
  "![Local](screens/local.png)",
  "![Video](https://example.com/demo.mp4?oc_client_token=fixture)",
  "https://example.com/clip.mp4?oc_url_token=fixture",
].join("\n\n");

export const renderMarkdownForExportStates: readonly ExportState[] = [
  {
    id: "render-markdown-for-export-copy",
    text: "First **bold** part. [Docs](https://example.com) [Unsafe](javascript:alert%281%29)",
    options: { purpose: "copy", width: 360 },
  },
  { id: "render-markdown-for-export-empty", text: "", options: { purpose: "copy", width: 360 } },
  { id: "render-markdown-for-export-copy-tilde", text: tildeSource, options: { purpose: "copy", width: 360 } },
  { id: "render-markdown-for-export-image-tilde", text: tildeSource, options: { purpose: "image", width: 360 } },
  { id: "render-markdown-for-export-copy-media", text: mediaSource, options: { purpose: "copy", width: 360 } },
  { id: "render-markdown-for-export-image-media", text: mediaSource, options: { purpose: "image", width: 360 } },
  {
    id: "render-markdown-for-export-image-code",
    text: `\`\`\`typescript\n${codeSource}\n\`\`\`\n\n\`\`\`javascript\n${codeSource}\n\`\`\`\n\n\`\`\`text\n\`\`\``,
    options: { purpose: "image", width: 360, syntaxStyle: "--md-syntax-string: currentColor" },
  },
  { id: "render-markdown-for-export-mermaid-copy", text: `\`\`\`mermaid\n${mermaidSource}\n\`\`\``, options: { purpose: "copy", width: 360 } },
  { id: "render-markdown-for-export-mermaid-image", text: `\`\`\`mermaid\n${mermaidSource}\n\`\`\``, options: { purpose: "image", width: 360 } },
  { id: "render-markdown-for-export-openui-copy", text: `\`\`\`openui-lang\n${openUiSource}\n\`\`\``, options: { purpose: "copy", width: 360 } },
  { id: "render-markdown-for-export-openui-reply", text: `\`\`\`\n${openUiSource}\n\`\`\``, options: { purpose: "image", width: 360 } },
  { id: "render-markdown-for-export-openui-prompt", text: `\`\`\`\n${openUiSource}\n\`\`\``, options: { purpose: "image", prompt: true, width: 360 } },
  {
    id: "render-markdown-for-export-narrow",
    text: "Le document conserve  \nles mots de la réponse  \nquand la colonne  \ndevient plus étroite.",
    options: { purpose: "image", width: 160 },
  },
  {
    id: "render-markdown-for-export-rtl",
    direction: "rtl",
    text: "النص المصدّر يحافظ على ترتيب الكلمات.",
    options: { purpose: "image", width: 360 },
  },
];

export function exportTextPreview(text: string): string {
  return text.trim().replace(/\n{3,}/g, "\n\n");
}
