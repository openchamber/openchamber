import { computed, keymap, Text, View, type InputRef, type JSX, type ViewRef } from "nsh";
import { Input as NativeInput, type DataTableCell, type DataTableColumn, type DataTableHeaderCell, type DataTableSelection } from "nsh/base";

import { direction, t } from "../lib/i18n";
import { cx } from "./class-names";
import { ColumnResizeHandle } from "./column-resize-handle";
import { ContextMenu, ContextMenuItem, ContextMenuSeparator, ContextMenuSub } from "./context-menu";
import { Icon } from "./icon";
import type { TableGridProps } from "./table-artifact";
import { ACTIVE_CELL, MIN_COLUMN_CHARS, TAIL_COLUMN } from "./table-artifact-grid";
import { CELL_PADDING, CHAR_WIDTH, MAX_FILTER_VALUES, part, ROW_KEY, type CellPosition } from "./table-artifact-model";
import type { TableGridState } from "./table-artifact-state";
import { openTableLink } from "./table-cell-helpers";

export function createTableCells(grid: TableGridState, props: TableGridProps) {
  const {
    widths, columnChars, columnCount, frozenColumns, viewRows, firstDataColumn, viewIndexOf, active, rangeEnd, comment, draft,
    releaseEditorBindings, finishEditing, moveFromEditor, select, stepFrom, restructure, helpers, commentPlacer, editor, pinnedRows,
    storeWidths, sort, toggleSort, startEditing, valueFilters, toggleValue, clearFilter,
  } = grid;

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
    grid.grid?.focus();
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
          grid.composing = false;
          field?.setSelection(draft().length);
          releaseEditorBindings();
          grid.editorBindings = [
            keymap.bind("escape", () => finishEditing(false), { when: "always", forFocus: true }),
            keymap.bind("tab", () => moveFromEditor(1), { when: "always", forFocus: true }),
            keymap.bind("shift+tab", () => moveFromEditor(-1), { when: "always", forFocus: true }),
          ];
        }}
        onCompositionChange={(event) => { grid.composing = event.composing; }}
        onChange={({ value }) => draft.set(value)}
        onSubmit={() => {
          if (grid.composing) return;
          finishEditing(true);
          select(stepFrom(current, 1, 0));
        }}
        onBlur={() => finishEditing(true)}
        class="-me-2 h-[1.125rem] flex-1 bg-transparent font-mono text-[12.5px] leading-[18px] text-foreground"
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
    const parts = () => helpers().cellParts?.(cell.text, props.hrefOf?.(rowIndex, column));
    return (
      <View
        testID={part(props.testID, `cell-${rowIndex}-${column}`)}
        ref={(view: ViewRef) => commentPlacer.track(view, rowIndex, column)}
        class="min-w-0 flex-1 -me-2"
      >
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
                  onPress={() => { if (entry.href) (props.openExternalUrl ?? openTableLink)(entry.href); }}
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
    return (helpers().columnValues?.(values) ?? values).slice(0, MAX_FILTER_VALUES);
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
                  grid.table?.select({ column: cell.column });
                  grid.grid?.focus();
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

  return { columns, data, cellClasses, renderCell, renderHeaderCell, onSelection };
}

export type TableCells = ReturnType<typeof createTableCells>;
