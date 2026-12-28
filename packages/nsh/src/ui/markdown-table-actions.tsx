import { cleanup, Clipboard, platform, signal, View } from "nsh";
import type { TextViewBlock, TextViewInline, TextViewTable, TextViewTableCell } from "nsh/base";
import { DesktopNative } from "openchamber-native";

import { downloadBrowserFile } from "../host/download";
import { t } from "../lib/i18n";
import { setTableCellWrap, tableCellWrap } from "../stores/chat-wrap";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { rowTooltip } from "./row-tooltip";
import { toast } from "./toast";

type TableFormat = "csv" | "tsv" | "md";
type DownloadFormat = Exclude<TableFormat, "tsv">;

const COPY_FORMATS = ["csv", "tsv", "md"] as const;
const DOWNLOAD_FORMATS = ["csv", "md"] as const;
const COPIED_FOR = 2000;
export const TABLE_CONTROL = "h-6 w-[1.625rem] shrink-0 flex-row items-center justify-center rounded-[5px] pointer-coarse:h-9 pointer-coarse:w-9";
export const PRESSED_TABLE_CONTROL = "bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection hover:text-interactive-selection-foreground active:bg-interactive-selection";

const escapeCell = (text: string) => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");

export type CellNodeText = (name: string, text: string) => string;

function cellText(nodes: readonly TextViewInline[], markdown: boolean, nodeText?: CellNodeText): string {
  return nodes.map((node) => {
    if (node.type === "text") return markdown ? escapeCell(node.text) : node.text;
    if (node.type === "code") return markdown ? escapeCell(node.code) : node.code;
    if (node.type === "link" && node.url) {
      const url = node.url.replace(/ /g, "%20");
      if (!markdown) return url;
      const label = escapeCell(cellText(node.content, false)).replace(/\[/g, "\\[").replace(/\]/g, "\\]");
      const destination = url.replace(/\|/g, "%7C");
      const target = /[()]/.test(destination) ? `<${destination.replace(/</g, "%3C").replace(/>/g, "%3E")}>` : destination;
      return `[${label}](${target})`;
    }
    if (node.type === "math") return markdown ? escapeCell(node.tex) : node.tex;
    if (node.type === "keyboard") return markdown ? escapeCell(node.text) : node.text;
    if (node.type === "break") return "";
    if (node.type === "custom" && nodeText) return nodeText(node.name, node.text ?? "");
    if ("content" in node && Array.isArray(node.content)) return cellText(node.content, markdown, nodeText);
    return "";
  }).join("");
}

function blocksText(blocks: readonly TextViewBlock[], markdown: boolean, nodeText?: CellNodeText): string {
  return blocks.map((block): string => {
    if (block.type === "paragraph" || block.type === "heading") return cellText(block.content, markdown, nodeText);
    if (block.type === "details") return cellText(block.summary, markdown, nodeText) + blocksText(block.children, markdown, nodeText);
    if (block.type === "blockquote") return blocksText(block.children, markdown, nodeText);
    if (block.type === "list") return block.items.map((item) => blocksText(item.children, markdown, nodeText)).join("");
    if (block.type === "codeBlock") return markdown ? escapeCell(block.code) : block.code;
    return "";
  }).join("");
}

function serialize(table: TextViewTable, format: TableFormat, nodeText?: CellNodeText): string {
  const rows = (table.head.length ? [table.head, ...(table.rows ?? [])] : (table.rows ?? []))
    .map((row) => row.map((cell: TextViewTableCell) => (cellText(cell.content, format === "md", nodeText) + blocksText(cell.children ?? [], format === "md", nodeText)).trim()));
  if (format === "md") {
    const [head = [], ...body] = rows;
    return [head, head.map(() => "---"), ...body].map((row) => `| ${row.join(" | ")} |`).join("\n");
  }
  const encode = format === "csv"
    ? (value: string) => /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
    : (value: string) => value.replace(/\t/g, "\\t").replace(/\r/g, "\\r").replace(/\n/g, "\\n");
  return rows.filter((row, index) => index > 0 || row.length > 0)
    .map((row) => row.map(encode).join(format === "csv" ? "," : "\t")).join("\n");
}

function TableControl(props: {
  label: string;
  pressed?: boolean;
  icon: IconName;
  onPress?: () => void;
}) {
  return (
    <View
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.pressed }}
      onPress={props.onPress}
      class={`${TABLE_CONTROL} ${props.pressed
        ? `${PRESSED_TABLE_CONTROL} focus-visible:bg-interactive-selection`
        : "text-btn-ghost-fg hover:bg-btn-ghost-bg-hover focus-visible:bg-btn-ghost-bg-hover"}`}
      tooltip={rowTooltip(props.label)}
    >
      <Icon name={props.icon} class="size-3.5" />
    </View>
  );
}

function FormatMenu<F extends TableFormat>(props: {
  icon: IconName;
  label: string;
  formats: readonly F[];
  onSelect: (format: F) => void;
}) {
  return (
    <DropdownMenu
      align="end"
      trigger={<TableControl label={props.label} icon={props.icon} />}
    >
      {props.formats.map((format) => (
        <DropdownMenuItem
          label={format === "md" ? "Markdown" : format.toUpperCase()}
          onSelect={() => props.onSelect(format)}
        />
      ))}
    </DropdownMenu>
  );
}

export function TextViewTableActions(props: { table: TextViewTable; nodeText?: CellNodeText }) {
  const copied = signal(false);
  let disposed = false;
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  cleanup(() => {
    disposed = true;
    if (resetTimer !== undefined) clearTimeout(resetTimer);
  });
  const copy = async (format: TableFormat) => {
    const text = serialize(props.table, format, props.nodeText);
    try {
      const result = await Clipboard.writeText(text);
      if (disposed || result === "failed") return;
      copied.set(true);
      if (resetTimer !== undefined) clearTimeout(resetTimer);
      resetTimer = setTimeout(() => copied.set(false), COPIED_FOR);
    } catch {
      return;
    }
  };
  const download = async (format: DownloadFormat) => {
    const text = serialize(props.table, format, props.nodeText);
    if (platform.os !== "web") {
      try {
        await DesktopNative.save(`table.${format}`, format, text);
      } catch {
        toast.error(t("filesView.toast.saveFailed"));
      }
      return;
    }
    downloadBrowserFile(`table.${format}`, new Blob([text], {
      type: format === "csv" ? "text/csv;charset=utf-8" : "text/markdown;charset=utf-8",
    }));
  };
  const wrap = () => tableCellWrap();
  return (
    <View class="mb-2 w-full flex-row items-center justify-end gap-1">
      <TableControl
        label={t(wrap() ? "markdownRenderer.table.actions.disableWrapTitle" : "markdownRenderer.table.actions.enableWrapTitle")}
        pressed={wrap()}
        icon="text-wrap"
        onPress={() => setTableCellWrap(!wrap())}
      />
      <FormatMenu
        label={t(copied() ? "markdownRenderer.code.actions.copiedTitle" : "markdownRenderer.table.actions.copyTitle")}
        icon={copied() ? "check" : "file-copy"}
        formats={COPY_FORMATS}
        onSelect={(format) => { void copy(format); }}
      />
      <FormatMenu
        label={t("markdownRenderer.table.actions.downloadTitle")}
        icon="download"
        formats={DOWNLOAD_FORMATS}
        onSelect={(format) => { void download(format); }}
      />
    </View>
  );
}
