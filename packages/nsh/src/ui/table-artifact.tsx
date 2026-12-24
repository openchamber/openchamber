import { Clipboard, cleanup, computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { InputRef, JSX, KeyEvent } from "nsh";
import { DataTable, Input as NativeInput } from "nsh/base";
import type { DataTableCell, DataTableColumn, DataTableHeaderCell, DataTableRef, DataTableSelection } from "nsh/base";

import { formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import { markSeen, traceTableRows } from "@/components/views/files/previews/cellTraces";
import { parseDelimitedText, setDelimitedFields } from "@/components/views/files/previews/delimitedText";
import type { TableDelimiter } from "@/components/views/files/previews/delimitedText";
import { reversalOf, shiftColumnChange, shiftRowChange, stepHistory } from "@/components/views/files/previews/tableHistory";
import type { TableEdit, TableHistoryEntry } from "@/components/views/files/previews/tableHistory";
import type { SortDirection } from "@/components/views/files/previews/tableCells";
import type { InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";
import { columnName } from "@/sync/document-attachments";

import { direction, t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { Button } from "./button";
import { cx } from "./class-names";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator, ContextMenuSub } from "./context-menu";
import { ColumnResizeHandle } from "./column-resize-handle";
import { Icon } from "./icon";
import { FieldEdges, FIELD_SURFACE, InputEscapeAction, NativeInput as FieldInput } from "./input/input";
import { QuoteCommentMenu } from "./quote-comment-menu";
import type { QuoteCommentDraft } from "./quote-comment-menu";
import { Tooltip } from "./tooltip";
import { UiBlock } from "./ui-block";
import { ACTIVE_CELL, gridClasses, pinnedRowClasses, TAIL_COLUMN } from "./table-artifact-grid";

const MIN_COLUMN_CHARS = 4;
const MAX_COLUMN_CHARS = 64;
const MAX_UNDO = 100;
const MAX_PASTE_COLUMN = 256;
const MAX_FILTER_VALUES = 500;
const COMMENT_DELAY_MS = 220;
const CHAR_WIDTH = 7.5;
const CELL_PADDING = 17;
const ROW_HEIGHT = 27;
const ROW_KEY = "__row";

// TableGrid re-runs when the app's focused-field state changes; keep the search controls across it.
const savedSearchOpen = signal(false);
const savedSearchQuery = signal("");
let savedSearchTable: string | undefined;

const PRESSED_CLASS = "bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection";

type CellText = { row: number; column: number; input: string };
type CellPosition = { row: number; column: number };
type ColumnWidths = Readonly<Record<number, number>>;
type CellPart = { text: string; href?: string };

export type TableEditing = {
  canEdit: (row: number, column: number) => boolean;
  inputOf: (row: number, column: number) => string;
  commit: (cells: CellText[]) => void;
  undo: () => void;
  redo: () => void;
  structure?: TableStructure;
};

export type TableStructure = {
  insertRow: (row: number) => void;
  deleteRow: (row: number) => void;
  insertColumn: (column: number) => void;
  deleteColumn: (column: number) => void;
};

export type TableCellHelpers = {
  sortedRowOrder: (rows: string[][], column: number, direction: SortDirection, pinnedRows: number) => number[];
  cellParts: (text: string, href?: string) => CellPart[];
  selectionSummary: (values: string[]) => { count: number; sum: string; average: string } | null;
  fromTsv: (text: string) => string[][];
  toTsv: (rows: string[][]) => string;
  chartProgram: (rows: string[][], headings: string[]) => string | null;
  columnValues: (values: string[]) => string[];
};

export type TableWidthMemory = {
  load: (table: string) => ColumnWidths;
  save: (table: string, widths: ColumnWidths) => void;
};

export type TableCommentDraft = {
  target: InlineCommentDraftTarget | null;
  addDraft: (target: InlineCommentDraftTarget, draft: QuoteCommentDraft) => string | null;
  focusChatInput?: () => void;
};

const measureColumnChars = (header: string[], rows: string[][], columnCount: number): number[] => {
  const widths = Array.from({ length: columnCount }, (_, column) => (header[column] ?? "").length);
  for (const row of rows) {
    for (let column = 0; column < row.length; column += 1) {
      const length = row[column]?.length ?? 0;
      if (length > (widths[column] ?? 0)) widths[column] = length;
    }
  }
  return widths.map((width) => Math.min(MAX_COLUMN_CHARS, Math.max(MIN_COLUMN_CHARS, width)));
};

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

export type TableGridProps = {
  tableId: string;
  header: string[];
  rows: string[][];
  rowLabels?: Array<string | number>;
  columnCount: number;
  dataColumnCount?: number;
  totalRows: number;
  sizeBytes: number | null;
  pinnedRows?: number;
  hrefOf?: (row: number, column: number) => string | undefined;
  editing?: TableEditing;
  describeCell?: (row: number, column: number) => string;
  commentTarget?: { fileLabel: string; place?: string };
  commentDraft?: TableCommentDraft;
  changedCells?: ReadonlySet<string>;
  onSeen?: (keys: string[]) => void;
  status?: string;
  statusHint?: string;
  onSort?: (sort: { column: number; direction: SortDirection } | null) => void;
  actions?: JSX.Element | (() => JSX.Element);
  cells?: Partial<TableCellHelpers>;
  widthMemory?: TableWidthMemory;
  openExternalUrl?: (url: string) => void;
  testID?: string;
};

export function TableGrid(props: TableGridProps) {
  const pinnedRows = () => props.pinnedRows ?? 0;
  const columnCount = () => props.columnCount;
  if (savedSearchTable !== props.tableId) {
    savedSearchTable = props.tableId;
    savedSearchOpen.set(false);
    savedSearchQuery.set("");
  }
  const columnChars = computed(() => measureColumnChars(props.header, props.rows, props.columnCount));
  const widths = signal<ColumnWidths>(untracked(() => props.widthMemory?.load(props.tableId) ?? {}));
  const sort = signal<{ column: number; direction: SortDirection } | null>(null);
  const order = signal<number[] | null>(null);
  const searchOpen = () => savedSearchOpen();
  const query = () => savedSearchQuery();
  const valueFilters = signal<ReadonlyMap<number, ReadonlySet<string>>>(new Map());
  const frozenColumns = signal(0);
  const active = signal<CellPosition | null>(null);
  const rangeEnd = signal<CellPosition | null>(null);
  const editor = signal<CellPosition | null>(null);
  const draft = signal("");
  const chartOpen = signal(false);
  const comment = signal<{ key: string; quote: string; anchor: { x: number; y: number } } | null>(null);
  const lockedComment = signal<ReturnType<typeof comment>>(null);
  const gridFrame = signal({ x: 0, y: 0, width: 0 });
  let table: DataTableRef | undefined;
  let editorBindings: Array<() => void> = [];
  let composing = false;
  const releaseEditorBindings = () => {
    for (const unbind of editorBindings) unbind();
    editorBindings = [];
  };
  cleanup(releaseEditorBindings);

  const viewRows = computed(() => {
    const rows = props.rows;
    const ordered = order();
    const base = ordered
      ? [...ordered.filter((row) => row < rows.length), ...Array.from({ length: Math.max(0, rows.length - ordered.length) }, (_, index) => ordered.length + index)]
      : Array.from({ length: rows.length }, (_, index) => index);
    const needle = query().trim().toLocaleLowerCase();
    const filters = valueFilters();
    if (!needle && filters.size === 0) return base;
    return base.filter((rowIndex) => {
      if (rowIndex < pinnedRows()) return true;
      const row = rows[rowIndex] ?? [];
      if (needle && !row.some((value) => value.toLocaleLowerCase().includes(needle))) return false;
      for (const [column, hidden] of filters) if (hidden.has(row[column] ?? "")) return false;
      return true;
    });
  });
  const viewIndexOf = computed(() => new Map(viewRows().map((row, index) => [row, index])));
  const isFiltered = () => viewRows().length < props.rows.length;

  const range = computed(() => {
    const start = active();
    if (!start || start.row < 0) return null;
    const end = rangeEnd() ?? start;
    const firstView = viewIndexOf().get(start.row) ?? 0;
    const lastView = viewIndexOf().get(end.row) ?? firstView;
    return {
      top: Math.min(firstView, lastView),
      bottom: Math.max(firstView, lastView),
      left: Math.min(start.column, end.column),
      right: Math.max(start.column, end.column),
    };
  });
  const isMultiCell = () => {
    const current = range();
    return Boolean(current && (current.top !== current.bottom || current.left !== current.right));
  };
  const rangeRows = () => {
    const current = range();
    return current
      ? viewRows().slice(current.top, current.bottom + 1).map((row) => (props.rows[row] ?? []).slice(current.left, current.right + 1))
      : [];
  };
  const reference = (viewIndex: number, column: number) => {
    const row = viewRows()[viewIndex] ?? 0;
    return `${columnName(column)}${props.rowLabels?.[row] ?? row + 2}`;
  };
  const rangeName = () => {
    const current = range();
    if (!current) return "";
    return isMultiCell() ? `${reference(current.top, current.left)}:${reference(current.bottom, current.right)}` : reference(current.top, current.left);
  };
  const selection = computed(() => (isMultiCell() ? props.cells?.selectionSummary?.(rangeRows().flat()) : null));
  const selectionChart = computed(() => {
    const current = range();
    if (!isMultiCell() || !current) return null;
    const headings = (pinnedRows() > 0 ? props.rows[0] ?? [] : props.header).slice(current.left, current.right + 1);
    return props.cells?.chartProgram?.(rangeRows(), headings) ?? null;
  });

  const summary = () =>
    props.totalRows === 1
      ? t("filesView.artifact.table.rowsSingle", { rows: props.totalRows, columns: props.dataColumnCount ?? props.columnCount })
      : t("filesView.artifact.table.rowsPlural", { rows: props.totalRows, columns: props.dataColumnCount ?? props.columnCount });

  const selectedPlace = () => {
    const start = active();
    return !isMultiCell() && start && start.row >= 0 && props.describeCell ? props.describeCell(start.row, start.column) : rangeName();
  };

  effect(() => {
    const current = range();
    const changed = props.changedCells;
    if (!current || !changed || changed.size === 0) return;
    untracked(() => {
      const inView = Array.from(changed).filter((key) => {
        const [row, column] = key.split(":").map(Number);
        const viewIndex = viewIndexOf().get(row ?? -1);
        return viewIndex !== undefined && viewIndex >= current.top && viewIndex <= current.bottom && (column ?? -1) >= current.left && (column ?? -1) <= current.right;
      });
      if (inView.length > 0) props.onSeen?.(inView);
    });
  });

  effect(() => {
    query();
    valueFilters();
    untracked(() => {
      active.set(null);
      rangeEnd.set(null);
      comment.set(null);
    });
  });

  effect(() => {
    const name = rangeName();
    const target = props.commentTarget;
    if (!name || !target || editor()) {
      untracked(() => comment.set(null));
      return;
    }
    const timer = setTimeout(() => {
      const frame = gridFrame();
      const quote = commentQuote();
      if (quote) comment.set({ key: name, quote, anchor: { x: frame.x + frame.width / 2, y: frame.y + 48 } });
    }, COMMENT_DELAY_MS);
    return () => clearTimeout(timer);
  });

  const commentQuote = () => {
    const current = range();
    if (!current) return "";
    const place = [props.commentTarget?.place, rangeName()].filter(Boolean).join(", ");
    const headingRow = pinnedRows() > 0 ? props.rows[0] : props.header;
    const heading = current.top === 0 && pinnedRows() > 0 ? null : headingRow?.slice(current.left, current.right + 1);
    const text = props.cells?.toTsv?.(heading && heading.some(Boolean) ? [heading, ...rangeRows()] : rangeRows());
    return text === undefined ? "" : `${place}:\n${text}`;
  };

  const toggleSort = (column: number) => {
    const current = sort();
    if (current?.column === column && current.direction === "descending") {
      sort.set(null);
      order.set(null);
      props.onSort?.(null);
      return;
    }
    const direction: SortDirection = current?.column === column ? "descending" : "ascending";
    sort.set({ column, direction });
    if (props.onSort) props.onSort({ column, direction });
    else order.set(props.cells?.sortedRowOrder?.(props.rows, column, direction, pinnedRows()) ?? null);
  };

  const toggleValue = (column: number, value: string) => {
    const next = new Map(valueFilters());
    const hidden = new Set(valueFilters().get(column));
    if (hidden.has(value)) hidden.delete(value);
    else hidden.add(value);
    if (hidden.size === 0) next.delete(column);
    else next.set(column, hidden);
    valueFilters.set(next);
  };
  const clearFilter = (column: number) => {
    const next = new Map(valueFilters());
    next.delete(column);
    valueFilters.set(next);
  };

  const restructure = (change: () => void) => {
    sort.set(null);
    order.set(null);
    active.set(null);
    rangeEnd.set(null);
    change();
  };

  const storeWidths = (next: ColumnWidths) => {
    widths.set(next);
    props.widthMemory?.save(props.tableId, next);
  };

  const select = (position: CellPosition) => {
    active.set(position);
    rangeEnd.set(null);
    comment.set(null);
    const viewIndex = viewIndexOf().get(position.row);
    if (viewIndex !== undefined) {
      table?.select({ row: viewIndex, column: position.column + firstDataColumn() });
      table?.scrollToRow(viewIndex);
    }
    table?.scrollToColumn(String(position.column));
  };

  const extend = (start: CellPosition, end: CellPosition) => {
    rangeEnd.set(end);
    comment.set(null);
    const first = viewIndexOf().get(start.row);
    const last = viewIndexOf().get(end.row);
    if (first === undefined || last === undefined) return;
    const offset = firstDataColumn();
    table?.select({ range: { start: { row: first, column: start.column + offset }, end: { row: last, column: end.column + offset } } });
  };

  const startEditing = (position: CellPosition, seed?: string) => {
    if (!props.editing?.canEdit(position.row, position.column)) return;
    active.set(position);
    draft.set(seed ?? props.editing.inputOf(position.row, position.column));
    editor.set(position);
  };
  const finishEditing = (commit: boolean) => {
    const current = editor();
    if (!current) return;
    releaseEditorBindings();
    editor.set(null);
    if (commit && draft() !== props.editing?.inputOf(current.row, current.column)) {
      props.editing?.commit([{ row: current.row, column: current.column, input: draft() }]);
    }
    table?.focus();
  };
  const stepFrom = (position: CellPosition, rowStep: number, columnStep: number): CellPosition => {
    const rows = viewRows();
    const viewIndex = position.row < 0 ? -1 : viewIndexOf().get(position.row) ?? 0;
    const nextView = Math.min(rows.length - 1, Math.max(position.row < 0 ? -1 : 0, viewIndex + rowStep));
    const nextColumn = Math.min(columnCount() - 1, Math.max(0, position.column + columnStep));
    return { row: nextView < 0 ? -1 : rows[nextView] ?? 0, column: nextColumn };
  };

  const selectedCells = (): CellPosition[] => {
    const current = range();
    return current
      ? viewRows().slice(current.top, current.bottom + 1).flatMap((row) => Array.from({ length: current.right - current.left + 1 }, (_, offset) => ({ row, column: current.left + offset })))
      : [];
  };

  const selectAll = () => {
    const rows = viewRows();
    if (rows.length === 0) return;
    active.set({ row: rows[0] ?? 0, column: 0 });
    rangeEnd.set({ row: rows[rows.length - 1] ?? 0, column: columnCount() - 1 });
    table?.select({ range: { start: { row: 0, column: firstDataColumn() }, end: { row: rows.length - 1, column: firstDataColumn() + columnCount() - 1 } } });
  };

  const pasteText = (text: string) => {
    const editing = props.editing;
    const current = range();
    if (!editing || !current || editor() || !text) return;
    const records = props.cells?.fromTsv?.(text) ?? [];
    if (records.length === 0) return;
    const rows = viewRows();
    const cells: CellText[] = records.length === 1 && records[0]?.length === 1
      ? selectedCells().map((cell) => ({ ...cell, input: records[0]?.[0] ?? "" }))
      : records.flatMap((record, rowOffset) => record.map((input, columnOffset) => {
        const viewIndex = current.top + rowOffset;
        return { row: rows[viewIndex] ?? props.rows.length + viewIndex - rows.length, column: current.left + columnOffset, input };
      }));
    const allowed = cells.filter((cell) => cell.column < MAX_PASTE_COLUMN && editing.canEdit(cell.row, cell.column));
    if (allowed.length > 0) editing.commit(allowed);
  };

  const onGridKey = (event: KeyEvent) => {
    const command = !event.modifiers.altGraph && (event.modifiers.platform || event.modifiers.control);
    const key = event.key.toLowerCase();
    if (command && key === "z" && props.editing) {
      if (event.modifiers.shift) props.editing.redo();
      else props.editing.undo();
      return;
    }
    if (command && key === "a") {
      selectAll();
      return;
    }
    if (command && key === "v") {
      const target = range();
      if (!props.editing || !target) return;
      void Clipboard.readText().then((text) => {
        if (range() === target) pasteText(text);
      }, () => {});
      return;
    }
    const start = active();
    if (!start || editor()) return;
    if (event.key === "Escape") {
      if (comment()) comment.set(null);
      else {
        active.set(null);
        rangeEnd.set(null);
        table?.select(null);
      }
      return;
    }
    if (command && key === "c") {
      const text = start.row < 0 ? props.header[start.column] ?? "" : props.cells?.toTsv?.(rangeRows());
      if (text !== undefined) void Clipboard.writeText(text);
      return;
    }
    if (command || (event.modifiers.alt && !event.modifiers.altGraph)) return;
    const horizontal = direction() === "rtl" ? -1 : 1;
    const steps = new Map<string, [number, number]>([
      ["ArrowUp", [-1, 0]],
      ["ArrowDown", [1, 0]],
      ["ArrowLeft", [0, -horizontal]],
      ["ArrowRight", [0, horizontal]],
      ["Tab", [0, event.modifiers.shift ? -1 : 1]],
    ]);
    const step = steps.get(event.key);
    if (step && event.modifiers.shift && event.key !== "Tab" && start.row >= 0) {
      extend(start, stepFrom(rangeEnd() ?? start, ...step));
    } else if (step) {
      select(stepFrom(start, ...step));
    } else if (event.key === "Enter" || event.key === "F2") {
      startEditing(start);
    } else if ((event.key === "Delete" || event.key === "Backspace") && props.editing) {
      const editing = props.editing;
      const cells = selectedCells().filter((cell) => editing.canEdit(cell.row, cell.column) && editing.inputOf(cell.row, cell.column) !== "");
      if (cells.length > 0) editing.commit(cells.map((cell) => ({ ...cell, input: "" })));
    } else if (event.key.length === 1 && props.editing) {
      startEditing(start, event.key);
    }
  };

  const moveFromEditor = (step: number) => {
    const current = editor();
    if (!current) return;
    finishEditing(true);
    select(stepFrom(current, 0, step));
  };

  const firstDataColumn = () => (props.rowLabels ? 1 : 0);

  const columnWidth = (column: number) => widths()[column] ?? (columnChars()[column] ?? MIN_COLUMN_CHARS) * CHAR_WIDTH + CELL_PADDING;

  const columns = (): DataTableColumn[] => {
    const list: DataTableColumn[] = [];
    if (props.rowLabels) {
      const gutterChars = Math.max(3, String(props.rowLabels[props.rowLabels.length - 1] ?? "").length);
      list.push({ key: ROW_KEY, title: "", width: gutterChars * CHAR_WIDTH + CELL_PADDING, fixed: direction() === "rtl" ? "right" : "left", align: "end", resizable: false, sortable: false, cellClass: "bg-surface-subtle text-muted-foreground" });
    }
    for (let column = 0; column < columnCount(); column += 1) {
      list.push({
        key: String(column),
        title: props.header[column] ?? "",
        width: columnWidth(column),
        fixed: column < frozenColumns() ? (direction() === "rtl" ? "right" : "left") : undefined,
        sortable: false,
        resizable: false,
      });
    }
    list.push(TAIL_COLUMN);
    return list;
  };

  const data = computed(() => viewRows().map((rowIndex) => {
    const row = props.rows[rowIndex] ?? [];
    const record: Record<string, string> = props.rowLabels ? { [ROW_KEY]: String(props.rowLabels[rowIndex] ?? "") } : {};
    for (let column = 0; column < columnCount(); column += 1) record[String(column)] = row[column] ?? "";
    return record;
  }));

  const cellClasses = () => {
    const changed = props.changedCells;
    if (!changed || changed.size === 0) return [];
    const offset = firstDataColumn();
    return Array.from(changed).flatMap((key) => {
      const [row, column] = key.split(":").map(Number);
      const viewIndex = viewIndexOf().get(row ?? -1);
      return viewIndex === undefined || column === undefined ? [] : [{ row: viewIndex, column: column + offset, class: "bg-status-success/22" }];
    });
  };

  const toPosition = (viewRow: number, tableColumn: number): CellPosition => ({ row: viewRows()[viewRow] ?? viewRow, column: tableColumn - firstDataColumn() });

  const onSelection = (next: DataTableSelection | null) => {
    if (!next) {
      active.set(null);
      rangeEnd.set(null);
      return;
    }
    const offset = firstDataColumn();
    const dataColumn = (column: number) => Math.min(offset + columnCount() - 1, Math.max(offset, column));
    if (next.range) {
      const start = toPosition(next.range.start.row, dataColumn(next.range.start.column));
      const end = toPosition(next.range.end.row, dataColumn(next.range.end.column));
      active.set(start);
      rangeEnd.set(start.row === end.row && start.column === end.column ? null : end);
    } else if (next.row !== null && next.row !== undefined && next.column !== null && next.column !== undefined) {
      if (next.column < offset) {
        const row = viewRows()[next.row] ?? 0;
        active.set({ row, column: 0 });
        rangeEnd.set({ row, column: columnCount() - 1 });
      } else {
        active.set(toPosition(next.row, next.column));
        rangeEnd.set(null);
      }
    } else if (next.column !== null && next.column !== undefined) {
      const rows = viewRows();
      const column = next.column - offset;
      active.set({ row: rows[0] ?? 0, column });
      rangeEnd.set({ row: rows[rows.length - 1] ?? 0, column });
    }
    comment.set(null);
  };

  const cellLabel = (position: CellPosition) =>
    `${props.header[position.column] ?? ""}${position.row < 0 ? "" : ` ${props.rowLabels?.[position.row] ?? position.row + 2}`}`;

  const renderEditor = (current: CellPosition) => {
    let field: InputRef | undefined;
    return (
      <NativeInput
        ref={(ref) => { field = ref; }}
        testID={part(props.testID, "editor")}
        multiline
        autoFocus
        submitBehavior="submit"
        value={draft()}
        accessibilityLabel={cellLabel(current)}
        onFocus={() => {
          composing = false;
          field?.setSelection(draft().length);
          releaseEditorBindings();
          editorBindings = [
            keymap.bind("escape", () => finishEditing(false), { when: "always", forFocus: true }),
            keymap.bind("tab", () => moveFromEditor(1), { when: "always", forFocus: true }),
            keymap.bind("shift+tab", () => moveFromEditor(-1), { when: "always", forFocus: true }),
          ];
        }}
        onCompositionChange={(event) => { composing = event.composing; }}
        onChange={({ value }) => draft.set(value)}
        onSubmit={() => {
          if (composing) return;
          finishEditing(true);
          select(stepFrom(current, 1, 0));
        }}
        onBlur={() => finishEditing(true)}
        class="-me-2 h-[18px] flex-1 bg-transparent font-mono text-[12.5px] leading-[18px] text-foreground"
      />
    );
  };

  const renderCell = (cell: DataTableCell): JSX.Element => {
    const rowIndex = viewRows()[cell.row] ?? cell.row;
    if (cell.key === ROW_KEY) {
      const label = <Text testID={part(props.testID, `row-${rowIndex}`)} class="truncate text-end text-muted-foreground" style={{ direction: "ltr" }}>{cell.text}</Text>;
      return props.editing?.structure ? (
        <ContextMenu trigger={label} popupClass="w-56">
          <ContextMenuItem onSelect={() => restructure(() => props.editing?.structure?.insertRow(rowIndex))} label={t("filesView.artifact.table.insertRow")} />
          <ContextMenuItem onSelect={() => restructure(() => props.editing?.structure?.deleteRow(rowIndex))} label={t("filesView.artifact.table.deleteRow")} />
        </ContextMenu>
      ) : label;
    }
    if (cell.key === TAIL_COLUMN.key) return <View />;
    const column = cell.column - firstDataColumn();
    const parts = () => props.cells?.cellParts?.(cell.text, props.hrefOf?.(rowIndex, column));
    return (
      <View testID={part(props.testID, `cell-${rowIndex}-${column}`)} class="min-w-0 flex-1 -me-2">
        {() => {
          const current = editor();
          if (current?.row === rowIndex && current.column === column) return renderEditor(current);
          const entries = parts();
          return (
            <Text class="truncate text-foreground">
              {entries?.some((entry) => entry.href) ? entries.map((entry) => entry.href ? (
                <Text
                  role="link"
                  class="text-primary-base underline"
                  onPress={() => { if (entry.href) props.openExternalUrl?.(entry.href); }}
                >
                  {entry.text}
                </Text>
              ) : entry.text) : cell.text}
            </Text>
          );
        }}
      </View>
    );
  };

  const columnValues = (column: number) => {
    const unique = new Set<string>();
    for (let index = pinnedRows(); index < props.rows.length; index += 1) unique.add(props.rows[index]?.[column] ?? "");
    const values = Array.from(unique);
    return (props.cells?.columnValues?.(values) ?? values).slice(0, MAX_FILTER_VALUES);
  };

  const rememberWidth = (column: number, width: number) => storeWidths({ ...widths(), [column]: width });
  const resetWidth = (column: number) => {
    const { [column]: _removed, ...rest } = widths();
    storeWidths(rest);
  };

  const renderHeaderCell = (cell: DataTableHeaderCell) => {
    if (cell.key === ROW_KEY || cell.key === TAIL_COLUMN.key) return null;
    const column = cell.column - firstDataColumn();
    const sortLabel = () => t("filesView.artifact.table.sortBy", { column: cell.title || String(column + 1) });
    return (
      <View class={cx("relative min-w-0 flex-1", active()?.row === -1 && active()?.column === column && ACTIVE_CELL)}>
        {() => {
          const current = editor();
          if (current?.row === -1 && current.column === column) return <View class="flex-1 flex-row px-2 py-1">{renderEditor(current)}</View>;
          const heading = (
            <View
              testID={part(props.testID, `heading-${column}`)}
              role="button"
              accessibilityLabel={sortLabel()}
              onPress={(event) => {
                if (event.clickCount > 1) {
                  if (sort()?.column === column) toggleSort(column);
                  startEditing({ row: -1, column });
                } else if (event.modifiers.shift) {
                  const rows = viewRows();
                  if (rows.length === 0) return;
                  active.set({ row: rows[0] ?? 0, column });
                  rangeEnd.set({ row: rows[rows.length - 1] ?? 0, column });
                  table?.select({ column: cell.column });
                  table?.focus();
                } else toggleSort(column);
              }}
              class="min-w-0 flex-1 flex-row items-center gap-1 px-2 py-1 focus-visible:bg-interactive-hover"
            >
              <Text class="min-w-0 truncate">{cell.title}</Text>
              {() => {
                const currentSort = sort();
                return currentSort?.column === column ? <Icon name={currentSort.direction === "ascending" ? "arrow-up-s" : "arrow-down-s"} class="size-3.5 shrink-0" /> : null;
              }}
              {valueFilters().has(column) ? <View class="size-1.5 shrink-0 rounded-full bg-primary-base" /> : null}
            </View>
          );
          return (
            <ContextMenu trigger={heading} triggerClass="flex-1" popupClass="w-56">
              {columnMenu(column)}
            </ContextMenu>
          );
        }}
        <ColumnResizeHandle
          testID={part(props.testID, `resize-${column}`)}
          label={t("filesView.artifact.table.resizeColumn", { column: cell.title || String(column + 1) })}
          width={columnWidth(column)}
          rtl={direction() === "rtl"}
          onResize={(width) => widths.set({ ...widths(), [column]: width })}
          onResizeEnd={(width) => rememberWidth(column, width)}
          onReset={() => resetWidth(column)}
        />
      </View>
    );
  };

  const columnMenu = (column: number) => (
    <>
      <ContextMenuSub testID={part(props.testID, `heading-${column}-filter`)} label={t("filesView.artifact.table.filterValues")} contentClass="max-h-80 w-56">
        {() => columnValues(column).map((value, index) => (
          <ContextMenuItem
            testID={part(props.testID, `heading-${column}-value-${index}`)}
            closeOnSelect={false}
            onSelect={() => toggleValue(column, value)}
          >
            <Icon name="check" class={cx("me-2 size-4", valueFilters().get(column)?.has(value) && "opacity-0")} />
            <Text class="truncate">{value || t("filesView.artifact.table.emptyValue")}</Text>
          </ContextMenuItem>
        ))}
      </ContextMenuSub>
      {valueFilters().has(column) ? <ContextMenuItem testID={part(props.testID, `heading-${column}-clear-filter`)} onSelect={() => clearFilter(column)} label={t("filesView.artifact.table.clearFilter")} /> : null}
      <ContextMenuItem
        testID={part(props.testID, `heading-${column}-freeze`)}
        onSelect={() => frozenColumns.set(frozenColumns() === column + 1 ? 0 : column + 1)}
        label={t(frozenColumns() === column + 1 ? "filesView.artifact.table.unfreeze" : "filesView.artifact.table.freezeColumns")}
      />
      {props.editing?.structure ? (
        <>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={() => restructure(() => props.editing?.structure?.insertColumn(column))} label={t("filesView.artifact.table.insertColumn")} />
          <ContextMenuItem onSelect={() => restructure(() => props.editing?.structure?.deleteColumn(column))} label={t("filesView.artifact.table.deleteColumn")} />
        </>
      ) : null}
    </>
  );

  const facts = () => {
    const summaryOf = selection();
    return summaryOf ? [
      summaryOf.sum ? t("filesView.artifact.table.selectionSum", { value: summaryOf.sum }) : "",
      summaryOf.average ? t("filesView.artifact.table.selectionAverage", { value: summaryOf.average }) : "",
      t("filesView.artifact.table.selectionCount", { count: summaryOf.count }),
    ] : [];
  };

  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <ArtifactMetaBar
        testID={part(props.testID, "meta")}
        class="shrink"
        lead={selectedPlace() ? t("filesView.artifact.table.selected", { place: selectedPlace() }) : undefined}
        status={props.status}
        hint={props.statusHint}
        items={[
          ...facts(),
          selectedPlace() ? "" : summary(),
          isFiltered() ? t("filesView.artifact.table.filtered", { shown: viewRows().length, total: props.rows.length }) : "",
          !selectedPlace() && props.rows.length < props.totalRows ? t("filesView.artifact.table.truncated", { shown: props.rows.length, total: props.totalRows }) : "",
          selectedPlace() ? "" : formatArtifactSize(props.sizeBytes),
        ]}
        actions={() => (
          <>
            {searchOpen() ? (
              <InputEscapeAction.Provider value={() => {
                savedSearchQuery.set("");
                savedSearchOpen.set(false);
                table?.focus();
              }}>
                <View testID={part(props.testID, "search-field")} class={`${FIELD_SURFACE} h-7 w-40 min-w-0 flex-row items-center px-2.5`}>
                  <FieldEdges radius={7} />
                  <FieldInput
                    autoFocus
                    value={query()}
                    placeholder={t("filesView.artifact.table.search")}
                    accessibilityLabel={t("filesView.artifact.table.search")}
                    onChange={({ value }) => savedSearchQuery.set(value)}
                    class="h-[21px] flex-1 bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground selection:bg-interactive-selection"
                  />
                </View>
              </InputEscapeAction.Provider>
            ) : null}
            <Tooltip content={<Text>{t("filesView.artifact.table.search")}</Text>}>
              <Button
                testID={part(props.testID, "search")}
                variant="ghost"
                size="sm"
                pressed={searchOpen()}
                accessibilityLabel={t("filesView.artifact.table.search")}
                class={searchOpen() ? PRESSED_CLASS : undefined}
                onPress={() => {
                  if (searchOpen()) savedSearchQuery.set("");
                  savedSearchOpen.set(!searchOpen());
                }}
              >
                <Icon name="search" class="size-4" />
              </Button>
            </Tooltip>
            {selectionChart() ? (
              <Tooltip content={<Text>{t("filesView.artifact.table.chart")}</Text>}>
                <Button
                  testID={part(props.testID, "chart")}
                  variant="ghost"
                  size="sm"
                  pressed={chartOpen()}
                  accessibilityLabel={t("filesView.artifact.table.chart")}
                  class={chartOpen() ? PRESSED_CLASS : undefined}
                  onPress={() => chartOpen.set(!chartOpen())}
                >
                  <Icon name="bar-chart-2" class="size-4" />
                </Button>
              </Tooltip>
            ) : null}
            {props.actions}
          </>
        )}
      />
      {() => {
        const program = selectionChart();
        return chartOpen() && program ? (
          <View testID={part(props.testID, "chart-panel")} class="max-h-80 shrink-0 border-b border-edge-muted p-3">
            <UiBlock source={program} complete />
          </View>
        ) : null;
      }}
      {() => {
        const shown = lockedComment() ?? comment();
        const target = props.commentTarget;
        return shown && target ? (
          <QuoteCommentMenu
            testID={part(props.testID, "comment")}
            anchor={shown.anchor}
            quote={shown.quote}
            fileLabel={target.fileLabel}
            draftTarget={props.commentDraft?.target}
            addDraft={props.commentDraft?.addDraft}
            focusChatInput={props.commentDraft?.focusChatInput}
            onClose={() => {
              comment.set(null);
              lockedComment.set(null);
            }}
            onDirtyChange={(dirty: boolean) => lockedComment.set(dirty ? lockedComment() ?? shown : null)}
          />
        ) : null;
      }}
      {() =>
        columnCount() === 0 ? (
          <View testID={part(props.testID, "empty")} class="p-3">
            <Text class="text-[16px] leading-[24px] text-muted-foreground">{t("filesView.artifact.table.empty")}</Text>
          </View>
        ) : (
          <View
            class="min-h-0 flex-1 pe-1.5"
            captureKeys={active() ? [
              "tab", "shift+tab", "escape", "enter", "f2", "backspace", "delete",
              "up", "down", "left", "right", "shift+up", "shift+down", "shift+left", "shift+right",
              "mod+a", "mod+c", "mod+v", "mod+z", "mod+shift+z",
            ] : ["mod+z", "mod+shift+z"]}
            onKeyDown={(event) => { if (!editor()) onGridKey(event); }}
            onLayout={({ bounds }) => gridFrame.set({ x: bounds.origin.x, y: bounds.origin.y, width: bounds.size.width })}
          >
            <DataTable
              testID={part(props.testID, "grid")}
              class="min-h-0 flex-1"
              ref={(ref: DataTableRef) => { table = ref; }}
              accessibilityLabel={props.tableId}
              columns={columns()}
              data={data()}
              rowHeight={ROW_HEIGHT}
              rowHeader={false}
              cellSelectable
              cellRangeSelectable
              movableColumns={false}
              stripe fontFamily="mono"
              fontSize={12.5}
              cellClasses={cellClasses()}
              renderCell={renderCell}
              renderHeaderCell={renderHeaderCell}
              classes={gridClasses(pinnedRows())}
              rowClasses={pinnedRowClasses(pinnedRows())}
              onSelectionChange={({ selection: next }) => onSelection(next)}
              onDoublePress={({ target }) => {
                if (target.column === null || target.column === undefined) return;
                const column = target.column - firstDataColumn();
                if (column < 0 || column >= columnCount()) return;
                if (target.row !== null && target.row !== undefined) startEditing({ row: viewRows()[target.row] ?? target.row, column });
              }}
            />
          </View>
        )
      }
    </View>
  );
}

export type TableArtifactProps = {
  path: string;
  content: string;
  delimiter: TableDelimiter;
  sizeBytes: number | null;
  onContentChange?: (content: string) => void;
  cells?: Partial<TableCellHelpers>;
  openExternalUrl?: (url: string) => void;
  commentDraft?: TableCommentDraft;
  widthMemory?: TableWidthMemory;
  testID?: string;
};

export function TableArtifact(props: TableArtifactProps) {
  const table = computed(() => parseDelimitedText(props.content, props.delimiter));
  const undoStack: TableHistoryEntry[] = [];
  let redoStack: TableHistoryEntry[] = [];
  let ownChange = false;
  let latest = untracked(() => props.content);
  const changedCells = signal<ReadonlySet<string>>(new Set());

  effect(() => {
    const parsed = table();
    latest = props.content;
    if (parsed.columnCount === 0) return;
    untracked(() => {
      const unseen = traceTableRows(props.path, parsed.rows, ownChange);
      if (ownChange) ownChange = false;
      else changedCells.set(unseen);
    });
  });

  const change = (next: string) => {
    latest = next;
    ownChange = true;
    props.onContentChange?.(next);
  };
  const rows = computed(() => {
    const parsed = table();
    if (!props.onContentChange) return parsed.rows;
    const padded = parsed.rows.map((row) => [...row, ...Array.from({ length: parsed.columnCount + 1 - row.length }, () => "")]);
    return parsed.truncated ? padded : [...padded, Array.from({ length: parsed.columnCount + 1 }, () => "")];
  });
  const header = computed(() => {
    const parsed = table();
    return props.onContentChange ? [...parsed.header, ...Array.from({ length: parsed.columnCount + 1 - parsed.header.length }, () => "")] : parsed.header;
  });
  const pushStep = ({ change: edit, text }: TableEdit) => {
    undoStack.push(reversalOf(edit, latest, text));
    if (undoStack.length > MAX_UNDO) undoStack.shift();
    redoStack = [];
    change(text);
  };
  const travel = (from: TableHistoryEntry[], to: TableHistoryEntry[]) => {
    const step = stepHistory(from, latest, props.delimiter);
    if (!step) return;
    to.push(step.reversal);
    change(step.text);
  };
  const inputOf = (row: number, column: number) => (row < 0 ? header()[column] : rows()[row]?.[column]) ?? "";
  const editing = (): TableEditing | undefined => (props.onContentChange ? {
    canEdit: () => true,
    inputOf,
    commit: (cells) => {
      const currentHeader = header();
      const currentRows = rows();
      const edits = cells.map((cell) => ({
        record: cell.row + 1,
        column: cell.column,
        expected: (cell.row < 0 ? currentHeader[cell.column] : currentRows[cell.row]?.[cell.column]) ?? "",
        value: cell.input,
      }));
      pushStep({ change: { kind: "cells", cells: edits }, text: setDelimitedFields(latest, props.delimiter, edits) });
    },
    undo: () => travel(undoStack, redoStack),
    redo: () => travel(redoStack, undoStack),
    structure: {
      insertRow: (row) => pushStep(shiftRowChange(latest, props.delimiter, row + 1, 1)),
      deleteRow: (row) => pushStep(shiftRowChange(latest, props.delimiter, row + 1, -1)),
      insertColumn: (column) => pushStep(shiftColumnChange(latest, props.delimiter, column, 1)),
      deleteColumn: (column) => pushStep(shiftColumnChange(latest, props.delimiter, column, -1)),
    },
  } : undefined);

  return (
    <TableGrid
      testID={props.testID}
      tableId={props.path}
      header={header()}
      rows={rows()}
      rowLabels={rows().map((_, index) => index + 2)}
      columnCount={props.onContentChange ? table().columnCount + 1 : table().columnCount}
      dataColumnCount={table().dataColumnCount}
      totalRows={table().totalRows}
      sizeBytes={props.sizeBytes}
      editing={editing()}
      commentTarget={{ fileLabel: props.path }}
      commentDraft={props.commentDraft}
      changedCells={changedCells()}
      onSeen={(keys) => changedCells.set(markSeen(props.path, keys))}
      cells={props.cells}
      widthMemory={props.widthMemory}
      openExternalUrl={props.openExternalUrl}
    />
  );
}
