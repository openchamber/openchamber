import { cleanup, Clipboard, computed, context, signal, Text, View } from "nsh";
import type { JSX, ViewStyle } from "nsh";

import type { MarkdownTable as WebTable } from "@/components/chat/markdown/MarkdownTable";
import { proseTextDirection } from "@/lib/i18n/textDirection";

import { t } from "../lib/i18n";
import { ColumnResizeHandle } from "./column-resize-handle";
import { DropdownMenu, DropdownMenuItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";
import { rowTooltip } from "./row-tooltip";

type TableNode = NonNullable<Parameters<typeof WebTable>[0]["node"]>;
type TableFormat = "csv" | "tsv" | "md";
type DownloadFormat = Exclude<TableFormat, "tsv">;
type ColumnWidths = Readonly<Partial<Record<number, number>>>;

type TableMeasurement = {
  natural: readonly number[];
  available: number;
  chat?: { available: number; offset: number } | null;
};

type TableProps = {
  node?: TableNode;
  className?: string;
  children?: JSX.Element;
  style?: ViewStyle;
  dir?: "ltr" | "rtl" | "auto";
  "aria-label"?: string;
  testID?: string;
};

export type MarkdownTableProps = TableProps & {
  purpose?: "copy" | "image";
  settled?: boolean;
  tableWidthScope?: string;
  chatTableExpansion?: boolean;
  inMainChat?: boolean;
  tableCellWrap?: boolean;
  onTableCellWrapChange?: (wrap: boolean) => void;
  tableMeasurement?: TableMeasurement | null;
  columnWidths?: ColumnWidths;
  onColumnWidthsChange?: (tableId: string, widths: ColumnWidths) => void;
  copied?: boolean;
  copyText?: (text: string) => boolean | Promise<boolean>;
  onDownload?: (file: { name: string; mimeType: string; text: string }) => void;
  tableExports?: Partial<Record<TableFormat, string>>;
};

export type MarkdownTableCellProps = TableProps & {
  align?: "left" | "center" | "right" | "justify" | "char";
  colSpan?: number;
  rowSpan?: number;
};

const MIN_COLUMN = 120;
const WIDE_COLUMN = 280;
const COPY_FORMATS = ["csv", "tsv", "md"] as const;
const DOWNLOAD_FORMATS = ["csv", "md"] as const;
const PRESSED = "bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection hover:text-interactive-selection-foreground active:bg-interactive-selection";

function elements(node?: TableNode) {
  return node?.children.filter((child): child is TableNode => child.type === "element") ?? [];
}

function rowsOf(node?: TableNode) {
  return elements(node).flatMap((section) => (
    (section.tagName === "tr" ? [section] : elements(section).filter((row) => row.tagName === "tr"))
      .map((row) => ({ row, section: section.tagName, cells: elements(row).filter((cell) => cell.tagName === "th" || cell.tagName === "td") }))
  ));
}

function fitColumns(natural: readonly number[], available: number, wrap: boolean) {
  const widths = natural.map((width) => Math.min(Math.max(MIN_COLUMN, available || 320), width));
  if (!wrap || available <= 0) return widths;
  let open = widths.map((_, column) => column);
  let remaining = available;
  while (open.length > 0) {
    const share = remaining / open.length;
    const fitting = open.filter((column) => widths[column] <= share);
    if (fitting.length === 0) {
      const width = share < MIN_COLUMN ? WIDE_COLUMN : Math.floor(share);
      for (const column of open) widths[column] = Math.min(natural[column], Math.max(MIN_COLUMN, width));
      break;
    }
    for (const column of fitting) remaining -= widths[column];
    open = open.filter((column) => widths[column] > share);
  }
  return widths;
}

const escapeCell = (text: string) => text.replace(/\\/g, "\\\\").replace(/\|/g, "\\|");

function cellText(node: TableNode["children"][number], format?: TableFormat): string {
  if (node.type === "text") return format === "md" ? escapeCell(node.value) : node.value;
  if (node.type !== "element") return "";
  const href = node.properties.href;
  if (format && node.tagName === "a" && href) {
    const url = String(href).replace(/ /g, "%20");
    if (format !== "md") return url;
    const label = escapeCell(cellText(node)).replace(/\[/g, "\\[").replace(/\]/g, "\\]");
    const destination = url.replace(/\|/g, "%7C");
    const target = /[()]/.test(destination) ? `<${destination.replace(/</g, "%3C").replace(/>/g, "%3E")}>` : destination;
    return `[${label}](${target})`;
  }
  return node.children.map((child) => cellText(child, format)).join("");
}

function contentDirection(dir: TableProps["dir"], node?: TableNode) {
  return dir === "auto" ? proseTextDirection(node ? cellText(node) : "") : dir;
}

function serialize(rows: ReturnType<typeof rowsOf>, format: TableFormat): string {
  const data = rows.map(({ cells }) => cells.map((cell) => cellText(cell, format).trim()));
  if (format === "md") {
    const [head = [], ...body] = data;
    return [head, head.map(() => "---"), ...body].map((row) => `| ${row.join(" | ")} |`).join("\n");
  }
  const encode = format === "csv"
    ? (value: string) => /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
    : (value: string) => value.replace(/\t/g, "\\t").replace(/\r/g, "\\r").replace(/\n/g, "\\n");
  return data.filter((row, index) => index > 0 || row.length > 0)
    .map((row) => row.map(encode).join(format === "csv" ? "," : "\t")).join("\n");
}

type CellLayout = {
  column: number;
  span: number;
  last: boolean;
  firstHeading: boolean;
};

const TableLayout = context<{
  cell: (node: TableNode | undefined) => CellLayout | undefined;
  columnWidth: (column: number, span: number) => number | undefined;
  direction: () => "ltr" | "rtl";
  codeWrap: (column: number) => boolean;
  pendingWrap: () => boolean;
  observeIntrinsic: boolean;
  reportIntrinsic: (node: TableNode, width: number) => void;
  resizable: () => boolean;
  resize: (column: number, width: number) => void;
  commit: (column: number, width?: number) => void;
} | null>(null);

function inline(node: TableNode["children"][number], wrap: boolean): JSX.Element {
  if (node.type === "text") return node.value;
  if (node.type !== "element") return null;
  if (node.tagName === "br") return "\n";
  const children = node.children.map((child) => inline(child, wrap));
  switch (node.tagName) {
    case "code": return <Text class={`rounded-[6px] bg-markdown-inline-code-chip px-[0.35rem] py-[0.1rem] font-mono text-[12px] leading-[15px] text-markdown-inline-code ${wrap ? "" : "whitespace-nowrap"}`}>{children}</Text>;
    case "strong": return <Text class="font-semibold">{children}</Text>;
    case "em": return <Text class="italic">{children}</Text>;
    case "a": return <Text class="text-markdown-link">{children}</Text>;
    default: return children;
  }
}

export function MarkdownTableCell(props: MarkdownTableCellProps) {
  const layout = TableLayout();
  const cell = () => layout?.cell(props.node);
  const column = () => cell()?.column ?? 0;
  const width = () => layout?.columnWidth(column(), props.colSpan ?? cell()?.span ?? 1);
  const heading = () => props.node?.tagName === "th";
  const handle = () => cell()?.firstHeading && layout?.resizable() && width() !== undefined;
  const id = () => props.testID ? `${props.testID}-resize` : undefined;
  const align = () => props.align ?? props.node?.properties.align;
  const alignment = () => {
    const value = align();
    return value === "left" || value === "right" || value === "center" || value === "justify" ? value : heading() ? "left" : "start";
  };
  return (
    <View
      testID={props.testID}
      role={heading() ? "columnheader" : "cell"}
      accessibilityLabel={props["aria-label"]}
      class={`relative justify-center px-4 py-2.5 ${cell() && !cell()?.last ? "border-e border-border/60" : ""} ${props.className ?? ""}`}
      style={{ direction: contentDirection(props.dir, props.node), minWidth: layout?.pendingWrap() ? MIN_COLUMN : undefined, width: width(), ...props.style }}
    >
      {props.children ?? (
        <Text
          class={`text-[14px] leading-[23px] ${heading() ? "font-semibold text-foreground" : "text-foreground/90"}`}
          style={{ textAlign: alignment(), width: layout?.observeIntrinsic ? "max-content" : undefined }}
          onLayout={layout?.observeIntrinsic ? ({ bounds }) => {
            if (props.node) layout.reportIntrinsic(props.node, bounds.size.width + 32 + Number(!cell()?.last));
          } : undefined}
        >
          {props.node?.children.map((child) => inline(child, layout?.codeWrap(column()) ?? false))}
        </Text>
      )}
      {handle() && layout ? (
        <ColumnResizeHandle
          testID={id()}
          label={t("filesView.artifact.table.resizeColumn", { column: String(column() + 1) })}
          width={width() ?? 0}
          rtl={(contentDirection(props.dir, props.node) ?? layout.direction()) === "rtl"}
          onResize={(value) => layout.resize(column(), value)}
          onResizeEnd={(value) => layout.commit(column(), value)}
          onReset={() => layout.commit(column())}
        />
      ) : null}
    </View>
  );
}

function TableControl(props: {
  id?: string;
  label: string;
  pressed?: boolean;
  icon: IconName;
  onPress?: () => void;
}) {
  return (
    <View
      testID={props.id}
      role="button"
      accessibilityLabel={props.label}
      accessibilityState={{ pressed: props.pressed }}
      onPress={props.onPress}
      class={`h-6 w-[1.625rem] shrink-0 flex-row items-center justify-center rounded-[5px] ${props.pressed
        ? `${PRESSED} focus-visible:bg-interactive-selection`
        : "text-btn-ghost-fg hover:bg-btn-ghost-bg-hover focus-visible:bg-btn-ghost-bg-hover"}`}
      tooltip={rowTooltip(props.label, { testID: props.id ? `${props.id}-tooltip` : undefined })}
    >
      <Icon name={props.icon} class="size-3.5" />
    </View>
  );
}

function FormatMenu<F extends TableFormat>(props: {
  id?: string;
  icon: IconName;
  label: string;
  formats: readonly F[];
  onSelect: (format: F) => void;
}) {
  const id = (suffix: string) => props.id ? `${props.id}-${suffix}` : undefined;
  return (
    <DropdownMenu
      align="end"
      testID={id("menu")}
      trigger={<TableControl id={props.id} label={props.label} icon={props.icon} />}
    >
      {props.formats.map((format) => (
        <DropdownMenuItem
          testID={id(format)}
          label={format === "md" ? "Markdown" : format.toUpperCase()}
          onSelect={() => props.onSelect(format)}
        />
      ))}
    </DropdownMenu>
  );
}

export function MarkdownTable(props: MarkdownTableProps) {
  const rows = computed(() => rowsOf(props.node));
  const tableId = computed(() => props.tableWidthScope && !props.purpose
    ? `${props.tableWidthScope}#${elements(props.node).filter((child) => child.tagName === "thead").map((head) => cellText(head)).join("")}`
    : null);
  const cells = computed(() => {
    const entries = new Map<TableNode, CellLayout>();
    const firstHeading = rows().find((row) => row.section === "thead");
    for (const row of rows()) {
      let column = 0;
      row.cells.forEach((node, at) => {
        const span = Math.max(1, Number(node.properties.colSpan) || 1);
        entries.set(node, { column, span, last: at === row.cells.length - 1, firstHeading: row === firstHeading });
        column += span;
      });
    }
    return entries;
  });
  const direction = computed(() => contentDirection(props.dir, props.node) ?? "ltr");
  const ownWrap = signal(true);
  const wrap = () => props.tableCellWrap ?? ownWrap();
  const settled = () => props.settled ?? true;
  const measurement = () => settled() ? props.tableMeasurement : null;
  const intrinsic = signal<{ node?: TableNode; widths: ColumnWidths }>({ widths: {} });
  const intrinsicWidths = () => intrinsic().node === props.node ? intrinsic().widths : {};
  const expandedNode = signal<{ node?: TableNode } | null>(null);
  const ownWidths = signal<{ id: string; widths: ColumnWidths } | null>(null);
  const dragged = signal<{ id: string; column: number; width: number } | null>(null);
  const copied = signal(false);
  const scrollDistance = signal(0);
  const currentWidths = () => ownWidths()?.id === tableId() ? ownWidths()?.widths : props.columnWidths;
  let resetCopied: ReturnType<typeof setTimeout> | undefined;
  let active = true;
  cleanup(() => {
    active = false;
    clearTimeout(resetCopied);
  });

  const chatEnabled = () => Boolean(props.chatTableExpansion && props.inMainChat && settled());
  const canExpand = computed(() => {
    const measured = measurement();
    return Boolean(chatEnabled() && measured?.chat && measured.chat.available > measured.available + 48
      && measured.natural.reduce((sum, width) => sum + width, 0) > measured.available + 1);
  });
  const expanded = () => canExpand() && expandedNode() !== null && expandedNode()?.node === props.node;
  const expandedGeometry = () => expanded() ? measurement()?.chat : null;
  const fitted = computed(() => {
    const measured = measurement();
    return measured ? fitColumns(measured.natural, expandedGeometry()?.available ?? measured.available, wrap()) : undefined;
  });
  const widths = computed(() => fitted()?.map((size, column) => {
    const drag = dragged();
    return drag && drag.id === tableId() && drag.column === column ? drag.width : currentWidths()?.[column] ?? size;
  }));
  const intrinsicWidth = (width: number) => !settled() && wrap() ? Math.max(MIN_COLUMN, width) : width;
  const total = computed(() => widths()?.reduce((sum, width) => sum + width, 0));
  const intrinsicTotal = computed(() => Object.values(intrinsicWidths()).reduce<number>((sum, width) => sum + intrinsicWidth(width ?? 0), 0));
  const controlsWidth = () => props.purpose ? 0 : canExpand() ? 116 : 86;
  const frameWidth = () => {
    const size = total() ?? intrinsicTotal();
    const available = expandedGeometry()?.available ?? measurement()?.available;
    if (canExpand()) return available;
    if (available === undefined) return size ? Math.max(controlsWidth(), size + 2) : undefined;
    return Math.min(available + 2, Math.max(controlsWidth(), size + 2));
  };
  const overflow = () => Math.max(0, (total() ?? 0) + 2 - (frameWidth() ?? 0));
  const contextValue = {
    cell: (node: TableNode | undefined) => node ? cells().get(node) : undefined,
    columnWidth: (column: number, span: number) => {
      const fixed = widths();
      if (fixed) return fixed.slice(column, column + span).reduce((sum, value) => sum + value, 0);
      const width = intrinsicWidths()[column];
      return width === undefined ? undefined : intrinsicWidth(width);
    },
    direction,
    codeWrap: (column: number) => (measurement()?.natural[column] ?? 0) > (widths()?.[column] ?? Infinity),
    pendingWrap: () => !settled() && wrap(),
    get observeIntrinsic() { return !measurement(); },
    reportIntrinsic: (node: TableNode, width: number) => {
      const cell = cells().get(node);
      if (!cell) return;
      const current = intrinsicWidths();
      const next = Math.ceil(width);
      if (next > (current[cell.column] ?? 0)) intrinsic.set({ node: props.node, widths: { ...current, [cell.column]: next } });
    },
    resizable: () => tableId() !== null && fitted() !== undefined,
    resize: (column: number, width: number) => {
      const id = tableId();
      if (id) dragged.set({ id, column, width });
    },
    commit: (column: number, width?: number) => {
      const id = tableId();
      if (!id) return;
      const next = { ...currentWidths() };
      if (width === undefined) delete next[column];
      else next[column] = width;
      ownWidths.set({ id, widths: next });
      dragged.set(null);
      props.onColumnWidthsChange?.(id, next);
    },
  };

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const serializeAs = (format: TableFormat) => props.tableExports?.[format]
    ?? (props.node || !props.children ? serialize(rows(), format) : undefined);
  const copy = async (format: TableFormat) => {
    const text = serializeAs(format);
    if (text === undefined) return;
    try {
      const ok = props.copyText ? await props.copyText(text) : (await Clipboard.writeText(text)) !== "failed";
      if (!ok || !active) return;
      copied.set(true);
      clearTimeout(resetCopied);
      resetCopied = setTimeout(() => copied.set(false), 2000);
    } catch {
      return;
    }
  };
  const download = (format: DownloadFormat) => {
    const text = serializeAs(format);
    if (text === undefined) return;
    props.onDownload?.({
      name: `table.${format}`,
      mimeType: format === "csv" ? "text/csv;charset=utf-8" : "text/markdown;charset=utf-8",
      text,
    });
  };
  const showCopied = () => props.copied ?? copied();
  const fade = (edge: "start" | "end") => {
    const towardRight = (edge === "start") === (direction() === "ltr");
    return (
      <View
        class={`pointer-events-none absolute inset-y-0 z-10 w-5 ${edge === "start" ? "start-0" : "end-0"}`}
        style={{ backgroundImage: `linear-gradient(to ${towardRight ? "right" : "left"}, var(--surface-elevated), transparent)` }}
      />
    );
  };

  return (
    <View
      testID={props.testID}
      class="max-w-full min-w-0 flex-col items-start gap-2 my-[0.65rem]"
      style={{ width: canExpand() ? measurement()?.available : frameWidth(), direction: direction() }}
    >
      {!props.purpose ? (
        <View testID={id("controls")} class="w-full flex-row items-center justify-end gap-1">
          {canExpand() ? (
            <TableControl
              id={id("expand")}
              label={t(expanded() ? "markdownRenderer.table.actions.fitMessageWidthTitle" : "markdownRenderer.table.actions.expandTitle")}
              pressed={expanded()}
              icon="expand-horizontal"
              onPress={() => expandedNode.set(expanded() ? null : { node: props.node })}
            />
          ) : null}
          <TableControl
            id={id("wrap")}
            label={t(wrap() ? "markdownRenderer.table.actions.disableWrapTitle" : "markdownRenderer.table.actions.enableWrapTitle")}
            pressed={wrap()}
            icon="text-wrap"
            onPress={() => {
              const next = !wrap();
              ownWrap.set(next);
              props.onTableCellWrapChange?.(next);
            }}
          />
          <FormatMenu
            id={id("copy")}
            label={t(showCopied() ? "markdownRenderer.code.actions.copiedTitle" : "markdownRenderer.table.actions.copyTitle")}
            icon={showCopied() ? "check" : "file-copy"}
            formats={COPY_FORMATS}
            onSelect={(format) => { void copy(format); }}
          />
          <FormatMenu
            id={id("download")}
            label={t("markdownRenderer.table.actions.downloadTitle")}
            icon="download"
            formats={DOWNLOAD_FORMATS}
            onSelect={download}
          />
        </View>
      ) : null}
      <View
        testID={id("scroller")}
        class="relative overflow-hidden rounded-lg border border-border/80 bg-surface-elevated"
        style={{
          width: expandedGeometry() ? frameWidth() : "100%",
          left: expandedGeometry() ? expandedGeometry()?.offset : undefined,
        }}
      >
        <OverlayScroll
          axis="horizontal"
          fitContent
          rtl={direction() === "rtl"}
          scrollClass="w-full"
          onScroll={(offset) => scrollDistance.set(Math.abs(offset.x))}
        >
          <View
            testID={id("table")}
            role="table"
            selectable
            accessibilityLabel={props["aria-label"]}
            class={`shrink-0 flex-col ${props.className ?? ""}`}
            style={{ width: total(), ...props.style }}
          >
            <TableLayout.Provider value={contextValue}>
              {props.children ?? rows().map(({ cells: rowCells }, row) => (
                <View
                  testID={id(`row-${row}`)}
                  role="row"
                  class={`flex-row items-stretch ${row === 0 || row + 1 < rows().length ? "border-b border-border/60" : ""}`}
                >
                  {rowCells.map((node, column) => <MarkdownTableCell testID={id(`cell-${row}-${column}`)} node={node} />)}
                </View>
              ))}
            </TableLayout.Provider>
          </View>
        </OverlayScroll>
        {chatEnabled() && scrollDistance() > 1 ? fade("start") : null}
        {chatEnabled() && overflow() - scrollDistance() > 1 ? fade("end") : null}
      </View>
    </View>
  );
}
