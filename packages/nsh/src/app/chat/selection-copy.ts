import type { SelectableUnit } from "@/components/chat/messageSelection/selectableUnits";
import { formatSelectionMarkdown } from "@/components/chat/messageSelection/selectionMarkdown";

import { markdownToHtml } from "../../lib/markdown-html";

export function selectionClipboardItem(units: readonly SelectableUnit[]) {
  const text = formatSelectionMarkdown(units);
  return { text, html: markdownToHtml(text) };
}
