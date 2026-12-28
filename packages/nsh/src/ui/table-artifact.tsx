import { computed, effect, platform, signal, Text, untracked, View } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { DataTable } from "nsh/base";
import type { DataTableRef } from "nsh/base";

import { formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import { markSeen, traceTableRows } from "@/components/views/files/previews/cellTraces";
import { parseDelimitedText, setDelimitedFields } from "@/components/views/files/previews/delimitedText";
import type { TableDelimiter } from "@/components/views/files/previews/delimitedText";
import { reversalOf, shiftColumnChange, shiftRowChange, stepHistory } from "@/components/views/files/previews/tableHistory";
import type { TableEdit, TableHistoryEntry } from "@/components/views/files/previews/tableHistory";
import type { SortDirection } from "@/components/views/files/previews/tableCells";
import type { InlineCommentDraftTarget } from "@/stores/useInlineCommentDraftStore";

import { t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { Button } from "./button";
import { Icon } from "./icon";
import { FieldEdges, FIELD_SURFACE, InputEscapeAction, NativeInput as FieldInput } from "./input/input";
import { QuoteCommentMenu } from "./quote-comment-menu";
import type { QuoteCommentDraft } from "./quote-comment-menu";
import { Tooltip } from "./tooltip";
import { TypedLetters } from "./typed-letters";
import { UiBlock } from "./ui-block";
import { gridClasses, pinnedRowClasses } from "./table-artifact-grid";
import type { TableCellHelpers, TableWidthMemory } from "./table-cell-helpers";
import { CELL_TYPING_KEYS } from "./table-artifact-keys";
import type { CellText } from "./table-artifact-model";
import { createTableGrid } from "./table-artifact-state";
import { part } from "./table-artifact-model";
import { createTableCells } from "./table-artifact-cells";

const MAX_UNDO = 100;
const ROW_HEIGHT = 27;

const PRESSED_CLASS = "bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection";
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

export type TableCommentDraft = {
  target: InlineCommentDraftTarget | null;
  addDraft: (target: InlineCommentDraftTarget, draft: QuoteCommentDraft) => string | null;
  focusChatInput?: () => void;
};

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
  const grid = createTableGrid(props);
  const {
    columnCount, viewRows, firstDataColumn, comment, commentPlacer, editor, pinnedRows, startEditing, selection, selectedPlace,
    summary, isFiltered, searchOpen, query, selectionChart, chartOpen, commentOpen, shownComment, lockedComment, hasColumns,
    focusWithin,
    takesTyping,
    onTyped,
    onLetter,
  } = grid;

  const cells = createTableCells(grid, props);
  const { columns, data, cellClasses, renderCell, renderHeaderCell, onSelection } = cells;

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
                query.set("");
                searchOpen.set(false);
                grid.grid?.focus();
              }}>
                <View testID={part(props.testID, "search-field")} class={`${FIELD_SURFACE} h-7 w-40 min-w-0 flex-row items-center px-2.5`}>
                  <FieldEdges radius={7} />
                  <FieldInput
                    autoFocus
                    value={query()}
                    placeholder={t("filesView.artifact.table.search")}
                    accessibilityLabel={t("filesView.artifact.table.search")}
                    onChange={({ value }) => query.set(value)}
                    class="h-[1.3125rem] flex-1 bg-transparent text-[14px] text-foreground placeholder:text-muted-foreground selection:bg-interactive-selection"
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
                  if (searchOpen()) query.set("");
                  searchOpen.set(!searchOpen());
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
      {() => commentOpen() ? (
        <QuoteCommentMenu
          testID={part(props.testID, "comment")}
          anchor={shownComment()?.anchor ?? { x: 0, y: 0 }}
          quote={shownComment()?.quote ?? ""}
          fileLabel={props.commentTarget?.fileLabel ?? ""}
          draftTarget={props.commentDraft?.target}
          addDraft={props.commentDraft?.addDraft}
          focusChatInput={props.commentDraft?.focusChatInput}
          onClose={() => {
            comment.set(null);
            lockedComment.set(null);
          }}
          onDirtyChange={(dirty: boolean) => lockedComment.set(dirty ? shownComment() : null)}
        />
      ) : null}
      {() =>
        !hasColumns() ? (
          <View testID={part(props.testID, "empty")} class="p-3">
            <Text class="text-[16px] leading-[24px] text-muted-foreground">{t("filesView.artifact.table.empty")}</Text>
          </View>
        ) : (
          <View
            ref={(node: ViewRef) => { grid.grid = node; }}
            focusable
            class="min-h-0 flex-1 pe-1.5"
            captureKeys={platform.os === "web" && takesTyping() ? CELL_TYPING_KEYS : undefined}
            onKeyDown={platform.os === "web" ? onTyped : undefined}
            onFocusIn={() => focusWithin.set(true)}
            onFocusOut={() => focusWithin.set(false)}
          >
            {platform.os === "web" ? null : <TypedLetters active={takesTyping} onLetter={onLetter} />}
            <DataTable
              testID={part(props.testID, "grid")}
              class="min-h-0 flex-1"
              ref={(ref: DataTableRef) => { grid.table = ref; }}
              accessibilityLabel={props.tableId}
              columns={columns()}
              data={data()}
              rowHeight={ROW_HEIGHT}
              rowHeader={false}
              cellSelectable
              cellRangeSelectable
              rowSelectable={false}
              movableColumns={false}
              stripe fontFamily="mono"
              fontSize={12.5}
              cellClasses={cellClasses()}
              renderCell={renderCell}
              renderHeaderCell={renderHeaderCell}
              classes={gridClasses(pinnedRows())}
              rowClasses={pinnedRowClasses(pinnedRows())}
              onSelectionChange={({ selection: next }) => onSelection(next)}
              onVisibleRowsChange={commentPlacer.follow}
              onVisibleColumnsChange={commentPlacer.follow}
              onRowPress={() => { if (!editor()) grid.grid?.focus(); }}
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
