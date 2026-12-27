import { markdownToHtml } from "../../lib/markdown-html";
import { markdownToPlainText } from "../../lib/markdown-plain-text";

export function answerClipboardItem(markdown: string, plain: boolean) {
  return { text: plain ? markdownToPlainText(markdown) : markdown, html: markdownToHtml(markdown) };
}
