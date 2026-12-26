import { TextView } from "nsh/base";
import type { TextViewBlock, TextViewDocument, TextViewInline, TextViewTable } from "nsh/base";

import { hasMarkdownMediaCredentials, isBareVideoUrl, markdownMediaFilename } from "@/components/chat/markdown/markdownVideo";
import { fenceUiBlocks, loadProgramCheck, needsProgramCheck } from "@/components/chat/uiBlocks/taggedBlocks";
import type { Theme } from "@/types/theme";

export type MarkdownExportOptions = {
  purpose: "copy" | "image";
  syntaxStyle?: string | null;
  width?: number;
  theme?: Theme;
  prompt?: boolean;
  preparedHighlights?: ReadonlyMap<string, ReadonlyMap<string, readonly TextViewInline[]>>;
  mermaidDiagrams?: ReadonlyMap<string, readonly TextViewBlock[]>;
  uiBlocks?: ReadonlyMap<string, readonly TextViewBlock[]>;
};

export type MarkdownExport = {
  document: TextViewDocument;
  text: string;
  width: number;
  theme?: Theme;
  syntaxStyle?: string | null;
};

function mediaLabel(source: string, label?: string): TextViewInline {
  return {
    type: "text",
    text: label && !hasMarkdownMediaCredentials(label) ? label : markdownMediaFilename(source),
  };
}

function exportLinkAllowed(url: string): boolean {
  if (/[\s\p{Cc}\\]/u.test(url) || url.startsWith("//")) return false;
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  if (!scheme) return true;
  if (scheme === "file") return /^file:\/\/(?:localhost)?\//i.test(url);
  return /^(https?|mailto|tel|sms|callto|cid|xmpp|ircs?|news|nntp|feed|webcal|openchamber)$/.test(scheme);
}

function exportInline(nodes: readonly TextViewInline[]): TextViewInline[] {
  return nodes.flatMap((node): TextViewInline[] => {
    if (node.type === "image") return [mediaLabel(node.src, node.alt)];
    if (node.type === "link" && hasMarkdownMediaCredentials(node.url)) {
      const [label] = node.content;
      if (node.content.length === 1 && label?.type === "text" && label.text === node.url) {
        return [mediaLabel(node.url)];
      }
      return exportInline(node.content);
    }
    if (node.type === "link" && !exportLinkAllowed(node.url)) return exportInline(node.content);
    if ("content" in node && node.content) return [{ ...node, content: exportInline(node.content) }];
    return [node];
  });
}

function bareVideo(nodes: readonly TextViewInline[]): TextViewInline | undefined {
  if (nodes.length !== 1) return;
  const [node] = nodes;
  const label = node.type === "link" && node.content.length === 1 ? node.content[0] : node;
  if (label.type !== "text" || /\s/.test(label.text) || (node.type === "link" && label.text !== node.url)) return;
  if (isBareVideoUrl(label.text)) return mediaLabel(label.text);
}

function isImageParagraph(block: TextViewBlock | undefined): block is Extract<TextViewBlock, { type: "paragraph" }> {
  return block?.type === "paragraph" && block.content.length === 1 && block.content[0].type === "image";
}

function joinImageParagraphs(blocks: readonly TextViewBlock[]): TextViewBlock[] {
  const joined: TextViewBlock[] = [];
  blocks.forEach((block, index) => {
    const last = joined.at(-1);
    if (last?.type === "paragraph" && isImageParagraph(block) && isImageParagraph(blocks[index - 1])) {
      joined[joined.length - 1] = { ...last, content: [...last.content, { type: "text", text: "\n" }, ...block.content] };
    } else {
      joined.push(block);
    }
  });
  return joined;
}

function exportBlocks(blocks: readonly TextViewBlock[], options: MarkdownExportOptions): TextViewBlock[] {
  const cells = (row: TextViewTable["head"]) =>
    row.map((cell) => ({ ...cell, content: exportInline(cell.content) }));

  return joinImageParagraphs(blocks).flatMap((block): TextViewBlock[] => {
    switch (block.type) {
      case "paragraph": {
        const video = bareVideo(block.content);
        return [{ ...block, content: video ? [video] : exportInline(block.content) }];
      }
      case "heading":
        return [{ ...block, content: exportInline(block.content) }];
      case "blockquote":
        return [{ ...block, children: exportBlocks(block.children, options) }];
      case "list":
        return [{ ...block, items: block.items.map((item) => ({ ...item, children: exportBlocks(item.children, options) })) }];
      case "table":
        return [{ ...block, head: cells(block.head), rows: block.rows?.map(cells) }];
      case "details":
        return [{ ...block, summary: exportInline(block.summary), children: exportBlocks(block.children, options) }];
      case "custom":
        return [{
          ...block,
          content: block.content && exportInline(block.content),
          children: block.children && exportBlocks(block.children, options),
        }];
      case "codeBlock": {
        const { code, language } = block;
        if (options.purpose === "image") {
          const rendered = language === "mermaid" ? options.mermaidDiagrams?.get(code)
            : language === "openui-lang" && !options.prompt ? options.uiBlocks?.get(code)
            : undefined;
          if (rendered) return exportBlocks(rendered, { purpose: "image", preparedHighlights: options.preparedHighlights });
          const content = options.preparedHighlights?.get(language ?? "text")?.get(code);
          if (content) return [{ ...block, content: exportInline(content) }];
        }
        return [{ ...block, content: [{ type: "text", text: code }] }];
      }
      default:
        return [block];
    }
  });
}

function exportPlainText(document: TextViewDocument): string {
  const spaced: TextViewDocument = JSON.parse(JSON.stringify(document), (_key, value) =>
    value?.type === "break" ? { type: "text", text: "\n\n" } : value);
  return TextView.plainText(spaced);
}

export async function renderMarkdownForExport(text: string, options: MarkdownExportOptions): Promise<MarkdownExport> {
  const imageReply = options.purpose === "image" && !options.prompt;
  if (imageReply && needsProgramCheck(text)) await loadProgramCheck().catch(() => undefined);
  const parsed = TextView.parse(imageReply ? fenceUiBlocks(text) : text, { html: false, disclosures: true });
  const exportedDocument: TextViewDocument = {
    blocks: exportBlocks(parsed.blocks, options),
    footnotes: parsed.footnotes?.map((note) => ({ ...note, children: exportBlocks(note.children, options) })),
  };
  return {
    document: exportedDocument,
    text: exportPlainText(exportedDocument),
    width: options.width || 720,
    theme: options.theme,
    syntaxStyle: options.syntaxStyle,
  };
}
