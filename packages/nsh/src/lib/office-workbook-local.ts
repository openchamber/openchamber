import { getFileExtension } from "@/lib/toolHelpers";
import type { SheetView, WorkbookBook } from "@/components/views/files/previews/documentClient";
import { DEFAULT_TABLE_ROW_CAP } from "@/components/views/files/previews/delimitedText";
import type { BookChange, BookEdit, CellNote, CellPatch, SheetInfo, SheetLayout, SheetRows } from "@/components/views/files/previews/documentProtocol";
import { cellKey, type BookCell, type BookSheet, type CellChange, type WorkbookDocument } from "@/components/views/files/previews/workbook/model";
import { lastShownRow, openWorkbookDocument, sheetGrid, WorkbookSession, type CellInput, type CellRestore, type EditOutcome } from "@/components/views/files/previews/workbook/workbookSession";
import type { StructureChange } from "@/components/views/files/previews/workbook/model";

type Bytes = Uint8Array<ArrayBuffer>;
type OfficeWorkbook = Pick<WorkbookBook, "opened" | "layout" | "edit" | "restore" | "restructure" | "restoreBytes" | "seen" | "close">;
type LocalPreview = { kind: "workbook"; book: OfficeWorkbook; bytes: Bytes };

const cellInputOf = (cell: BookCell): string => {
  if (cell.formula) return `=${cell.formula}`;
  return cell.format?.isDate || cell.kind !== "number" ? cell.display : cell.raw;
};

const noteOf = (cell: BookCell): CellNote | null => {
  if (!cell.formula && !cell.href && cellInputOf(cell) === cell.display) return null;
  return { input: cellInputOf(cell), formula: cell.formula, href: cell.href };
};

const rowsOf = (sheet: BookSheet): SheetRows => ({
  rowCount: sheet.rowCount,
  lastShownRow: lastShownRow(sheet, DEFAULT_TABLE_ROW_CAP),
});

const headingRow = (cells: Iterable<BookCell>, rows: number): boolean => {
  if (rows < 2) return false;
  let count = 0;
  for (const cell of cells) {
    if (cell.row !== 1) continue;
    if (cell.kind !== "text" || cell.formula) return false;
    count += 1;
  }
  return count > 1;
};

const patchesOf = (changes: CellChange[]): CellPatch[] | null => {
  if (changes.length > 20_000) return null;
  return changes.map(({ sheet, row, column, next }) => ({
    sheet,
    row,
    column,
    display: next?.display ?? "",
    note: next ? noteOf(next) : null,
  }));
};

const unavailableEngine = async (): Promise<never> => {
  throw new Error("Formula engine is unavailable in this preview");
};

const localBook = (document: WorkbookDocument, name: string, bytes: Bytes): OfficeWorkbook => {
  const session = new WorkbookSession(document, name, bytes, unavailableEngine);
  const sheets = () => session.document.sheets;
  const opened = {
    sheets: sheets().map((sheet): SheetInfo => ({
      name: sheet.name,
      rowCount: sheet.rowCount,
      lastShownRow: lastShownRow(sheet, DEFAULT_TABLE_ROW_CAP),
      protected: sheet.protected,
    })),
    unseen: [] as string[],
    unsupported: session.unsupportedFormulas,
  };
  const layout = async (index: number, editable: boolean): Promise<SheetView> => {
    const source = sheets()[index];
    if (!source) throw new Error("This sheet is no longer open");
    const grid = sheetGrid(source, DEFAULT_TABLE_ROW_CAP, editable);
    const notes = new Map<string, CellNote>();
    for (const row of grid.rowNumbers) {
      for (let column = 0; column < grid.columnCount; column += 1) {
        const cell = source.cells.get(cellKey(row, column));
        const note = cell && noteOf(cell);
        if (note) notes.set(cellKey(row, column), note);
      }
    }
    const sheetLayout: SheetLayout = {
      ...grid,
      headingRow: headingRow(source.cells.values(), grid.rows.length),
      canRestructure: session.canRestructure(index),
      locked: Array.from(source.locked),
    };
    return { ...sheetLayout, rows: grid.rows, sheet: index, notes, lockedCells: new Set(sheetLayout.locked) };
  };
  const fromOutcome = (outcome: EditOutcome): BookEdit => {
    if (outcome.status !== "changed") return outcome;
    return {
      status: "changed",
      previous: outcome.previous,
      bytes: outcome.bytes,
      patches: patchesOf(outcome.changes),
      unsupported: session.unsupportedFormulas,
      rows: sheets().map(rowsOf),
    };
  };
  const moved = (next: Bytes, previousBytes: Bytes): BookChange & { previousBytes: Bytes } => ({
    bytes: next,
    patches: null,
    unsupported: session.unsupportedFormulas,
    rows: sheets().map(rowsOf),
    previousBytes,
  });
  return {
    opened,
    layout,
    async edit(index: number, cells: CellInput[]) {
      try {
        return fromOutcome(await session.edit(index, cells));
      } catch {
        return { status: "saved-nothing" as const };
      }
    },
    async restore(index: number, cells: CellRestore[]) {
      try {
        return fromOutcome(await session.restore(index, cells));
      } catch {
        return { status: "saved-nothing" as const };
      }
    },
    async restructure(change: StructureChange) {
      const { bytes: next, previousBytes } = await session.restructure(change);
      return moved(next, previousBytes);
    },
    async restoreBytes(next: Bytes) {
      const previousBytes = await session.restoreBytes(next);
      return moved(next, previousBytes);
    },
    seen(keys: string[]) {
      return Promise.resolve(keys);
    },
    close() {},
  };
};

export const readOfficePreviewLocal = async (name: string, _path: string, bytes: Bytes): Promise<LocalPreview | null> => {
  const extension = getFileExtension(name);
  if (extension !== "xlsx" && extension !== "ods") return null;
  const document = await openWorkbookDocument(name, bytes);
  if (!document || document.sheets.length === 0) return null;
  try {
    await new WorkbookSession(document, name, bytes, unavailableEngine).fillMissingResults();
  } catch {
    // Cached values are enough to show the sheet when the formula engine cannot load.
  }
  return { kind: "workbook", book: localBook(document, name, bytes), bytes };
};
