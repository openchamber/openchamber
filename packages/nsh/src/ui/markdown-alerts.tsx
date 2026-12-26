import { Text, View } from "nsh";
import type { TextViewBlock, TextViewCustomNode, TextViewDocument } from "nsh/base";

import { alertIconName, alertTitleKey } from "@/components/chat/markdown/markdownAlertPresentation";
import { markdownAlertKind } from "@/components/chat/markdown/remarkAlerts";
import type { MarkdownAlertKind } from "@/components/chat/markdown/remarkAlerts";

import { t } from "../lib/i18n";
import { inPage } from "../web/page/seam";
import { cx } from "./class-names";
import { Icon } from "./icon";

const ALERT_TITLE = "oc-alert-title";
const ALERT_MARKER = /\[!(?:note|tip|important|warning|caution)\]/i;

const REACT_BLOCK_GAP = 10.4;
const ENGINE_QUOTE_GAP = 11.2;

const TITLE_COLOR = {
  note: "text-status-info",
  tip: "text-status-success",
  important: "text-status-info",
  warning: "text-status-warning",
  caution: "text-status-error",
} satisfies Record<MarkdownAlertKind, string>;

export const mayHaveAlerts = (markdown: string) => ALERT_MARKER.test(markdown);

const titleBlock = (kind: MarkdownAlertKind): TextViewBlock => ({
  type: "custom",
  name: ALERT_TITLE,
  attributes: { kind },
  children: [{ type: "paragraph", content: [{ type: "text", text: t(alertTitleKey[kind]) }] }],
});

function titledBlocks(blocks: readonly TextViewBlock[]): TextViewBlock[] {
  return blocks.map((block): TextViewBlock => {
    if (block.type === "blockquote") {
      const children = titledBlocks(block.children);
      return { ...block, children: block.alert ? [titleBlock(block.alert), ...children] : children };
    }
    if (block.type === "details") return { ...block, children: titledBlocks(block.children) };
    if (block.type === "list") {
      return { ...block, items: block.items.map((item) => ({ ...item, children: titledBlocks(item.children) })) };
    }
    return block;
  });
}

export const withAlertTitles = (document: TextViewDocument): TextViewDocument => ({
  ...document,
  blocks: titledBlocks(document.blocks),
  footnotes: document.footnotes?.map((note) => ({ ...note, children: titledBlocks(note.children) })),
});

export function drawnAlertTitle(node: TextViewCustomNode) {
  const kind = node.name === ALERT_TITLE ? markdownAlertKind(node.attributes?.kind) : null;
  if (!kind) return null;
  return (
    <View class={cx("flex-row items-center gap-1.5 font-medium", TITLE_COLOR[kind])} style={{ marginBottom: inPage() ? 0 : REACT_BLOCK_GAP - ENGINE_QUOTE_GAP }}>
      <Icon name={alertIconName[kind]} class="size-4 shrink-0" />
      <Text class="min-w-0 shrink">{t(alertTitleKey[kind])}</Text>
    </View>
  );
}
