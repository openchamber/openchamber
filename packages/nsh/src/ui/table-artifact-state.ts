import { cleanup, Clipboard, computed, effect, signal, untracked, type KeyEvent, type ViewRef } from "nsh";
import type { DataTableRef } from "nsh/base";

import type { SortDirection } from "@/components/views/files/previews/tableCells";
import { columnName } from "@/sync/document-attachments";

import { reportLettersTaken } from "../host/focus";
import { direction, t } from "../lib/i18n";
import type { TableGridProps } from "./table-artifact";
import { createCommentPlacer, type TableComment } from "./table-artifact-comment";
import { measureColumnChars } from "./table-artifact-grid";
import { bindGridKeys, typedInCell, type GridKey } from "./table-artifact-keys";
import { MAX_PASTE_COLUMN, tableSearch, type CellPosition, type CellText, type ColumnWidths } from "./table-artifact-model";
import { appTableCells, appWidthMemory, type TableCellHelpers } from "./table-cell-helpers";

export function createTableGrid(props: TableGridProps) {
  const firstDataColumn = () => (props.rowLabels ? 1 : 0);
  const pinnedRows = () => props.pinnedRows ?? 0;
  const helpers = (): Partial<TableCellHelpers> => props.cells ?? appTableCells;
  const widthMemory = () => props.widthMemory ?? appWidthMemory;
  const columnCount = () => props.columnCount;
  const hasColumns = computed(() => columnCount() > 0);
  const search = tableSearch(untracked(() => props.tableId));
  const columnChars = computed(() => measureColumnChars(props.header, props.rows, props.columnCount));
  const widths = signal<ColumnWidths>(untracked(() => widthMemory().load(props.tableId)));
  const sort = signal<{ column: number; direction: SortDirection } | null>(null);
  const order = signal<number[] | null>(null);
  const searchOpen = search.open;
  const query = search.query;
  const valueFilters = signal<ReadonlyMap<number, ReadonlySet<string>>>(new Map());
  const frozenColumns = signal(0);
  const active = signal<CellPosition | null>(null);
  const rangeEnd = signal<CellPosition | null>(null);
  const editor = signal<CellPosition | null>(null);
  const draft = signal("");
  const chartOpen = signal(false);
  const focusWithin = signal(false);
  const comment = signal<TableComment | null>(null);
  const lockedComment = signal<TableComment | null>(null);
  const shownComment = computed(() => lockedComment() ?? comment());
  const commentOpen = computed(() => Boolean(shownComment() && props.commentTarget));
  let table: DataTableRef | undefined;
  let grid: ViewRef | undefined;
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
  const isSelected = (row: number, column: number) => {
    const current = range();
    const viewIndex = viewIndexOf().get(row);
    return Boolean(current && viewIndex !== undefined && viewIndex >= current.top && viewIndex <= current.bottom && column >= current.left && column <= current.right);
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
  const selection = computed(() => (isMultiCell() ? helpers().selectionSummary?.(rangeRows().flat()) : null));
  const selectionChart = computed(() => {
    const current = range();
    if (!isMultiCell() || !current) return null;
    const headings = (pinnedRows() > 0 ? props.rows[0] ?? [] : props.header).slice(current.left, current.right + 1);
    return helpers().chartProgram?.(rangeRows(), headings) ?? null;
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
    const changed = props.changedCells;
    if (!range() || !changed || changed.size === 0) return;
    untracked(() => {
      const inView = Array.from(changed).filter((key) => {
        const [row, column] = key.split(":").map(Number);
        return isSelected(row ?? -1, column ?? -1);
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
    return commentPlacer.schedule();
  });

  effect(() => {
    order();
    untracked(() => {
      const start = active();
      if (start && start.row >= 0) extend(start, rangeEnd() ?? start);
    });
  });

  const commentQuote = () => {
    const current = range();
    if (!current) return "";
    const place = [props.commentTarget?.place, rangeName()].filter(Boolean).join(", ");
    const headingRow = pinnedRows() > 0 ? props.rows[0] : props.header;
    const heading = current.top === 0 && pinnedRows() > 0 ? null : headingRow?.slice(current.left, current.right + 1);
    const text = helpers().toTsv?.(heading && heading.some(Boolean) ? [heading, ...rangeRows()] : rangeRows());
    return text === undefined ? "" : `${place}:\n${text}`;
  };

  const commentPlacer = createCommentPlacer({
    grid: () => grid,
    isSelected,
    selection: () => ({ key: rangeName(), quote: commentQuote() }),
    shown: comment,
    show: (next) => comment.set(next),
  });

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
    else order.set(helpers().sortedRowOrder?.(props.rows, column, direction, pinnedRows()) ?? null);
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
    widthMemory().save(props.tableId, next);
  };

  const select = (position: CellPosition) => {
    active.set(position);
    rangeEnd.set(null);
    comment.set(null);
    const viewIndex = viewIndexOf().get(position.row);
    if (viewIndex === undefined) table?.scrollToColumn(String(position.column));
    else table?.select({ row: viewIndex, column: position.column + firstDataColumn() });
  };

  const extend = (start: CellPosition, end: CellPosition) => {
    rangeEnd.set(start.row === end.row && start.column === end.column ? null : end);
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
    grid?.focus();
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
    const start = { row: rows[0] ?? 0, column: 0 };
    active.set(start);
    extend(start, { row: rows[rows.length - 1] ?? 0, column: columnCount() - 1 });
  };

  const pasteText = (text: string) => {
    const editing = props.editing;
    const current = range();
    if (!editing || !current || editor() || !text) return;
    const records = helpers().fromTsv?.(text) ?? [];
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

  const onGridKey = ({ key, command, shift }: GridKey) => {
    if (command && key === "z" && props.editing) {
      if (shift) props.editing.redo();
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
    if (key === "Escape") {
      if (comment()) comment.set(null);
      else {
        active.set(null);
        rangeEnd.set(null);
        table?.select(null);
      }
      return;
    }
    if (command && key === "c") {
      const text = start.row < 0 ? props.header[start.column] ?? "" : helpers().toTsv?.(rangeRows());
      if (text !== undefined) void Clipboard.writeText(text);
      return;
    }
    if (command) return;
    const horizontal = direction() === "rtl" ? -1 : 1;
    const steps = new Map<string, [number, number]>([
      ["ArrowUp", [-1, 0]],
      ["ArrowDown", [1, 0]],
      ["ArrowLeft", [0, -horizontal]],
      ["ArrowRight", [0, horizontal]],
      ["Tab", [0, shift ? -1 : 1]],
    ]);
    const step = steps.get(key);
    if (step && shift && key !== "Tab" && start.row >= 0) {
      extend(start, stepFrom(rangeEnd() ?? start, ...step));
    } else if (step) {
      select(stepFrom(start, ...step));
    } else if (key === "Enter" || key === "F2") {
      startEditing(start);
    } else if ((key === "Delete" || key === "Backspace") && props.editing) {
      const editing = props.editing;
      const cells = selectedCells().filter((cell) => editing.canEdit(cell.row, cell.column) && editing.inputOf(cell.row, cell.column) !== "");
      if (cells.length > 0) editing.commit(cells.map((cell) => ({ ...cell, input: "" })));
    } else if (key.length === 1 && props.editing) {
      startEditing(start, key);
    }
  };

  effect(() => {
    if (!focusWithin() || editor()) return;
    return bindGridKeys({ cell: active() !== null, editable: Boolean(props.editing) }, onGridKey);
  });
  const takesTyping = computed(() => focusWithin() && !editor() && active() !== null && Boolean(props.editing));
  reportLettersTaken(takesTyping);
  const onLetter = (letter: string) => {
    if (untracked(takesTyping)) onGridKey({ key: letter, command: false, shift: false });
  };
  const onTyped = (event: KeyEvent) => {
    const typed = untracked(takesTyping) ? typedInCell(event) : null;
    if (typed) onGridKey(typed);
  };

  const moveFromEditor = (step: number) => {
    const current = editor();
    if (!current) return;
    finishEditing(true);
    select(stepFrom(current, 0, step));
  };

  return {
    widths, columnChars, columnCount, frozenColumns, viewRows, firstDataColumn, viewIndexOf, active, rangeEnd, comment, draft,
    releaseEditorBindings, finishEditing, moveFromEditor, select, stepFrom, restructure, helpers, commentPlacer, editor, pinnedRows,
    storeWidths, sort, toggleSort, startEditing, valueFilters, toggleValue, clearFilter, selection, selectedPlace, summary, isFiltered,
    searchOpen, query, selectionChart, chartOpen, commentOpen, shownComment, lockedComment, hasColumns, focusWithin, takesTyping, onTyped, onLetter,
    get grid() { return grid; },
    set grid(value: typeof grid) { grid = value; },
    get composing() { return composing; },
    set composing(value: typeof composing) { composing = value; },
    get editorBindings() { return editorBindings; },
    set editorBindings(value: typeof editorBindings) { editorBindings = value; },
    get table() { return table; },
    set table(value: typeof table) { table = value; },
  };
}

export type TableGridState = ReturnType<typeof createTableGrid>;
