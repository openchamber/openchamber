import { host, signal, View } from "nsh";

import type { SheetView } from "@/components/views/files/previews/documentClient";
import type { BookEdit } from "@/components/views/files/previews/documentProtocol";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { OfficeArtifact, type NativeOfficePreview, type OfficeWorkbook } from "../../src/ui/office-artifact";
import { freshBytes, officeArtifactStates, pageHtml, workbookDocument, type OfficeArtifactState } from "../../src/ui/office-artifact.states";
import { probe } from "../probe";

function fixtureBook(state: OfficeArtifactState): OfficeWorkbook {
  const sheets = workbookDocument(state).sheets;
  const display = new Map([["1:0", "1"], ["3:1", "b"]]);
  const noChange = async (): Promise<BookEdit> => ({ status: "saved-nothing" });
  return {
    opened: { sheets: sheets.map(({ name, protected: locked }) => ({ name, protected: locked })), unseen: [], unsupported: 0 },
    layout: async (sheet, editable): Promise<SheetView> => {
      probe(`${state.id}:layout:${sheet}:${editable}`)();
      if (state.branch === "book-layout-loading") return new Promise(() => undefined);
      if (state.branch === "book-layout-error") throw new Error("Sheet unavailable");
      const header = editable ? ["A", "B", "C"] : ["A", "B"];
      const rowNumbers = editable ? [1, 2, 3, 4] : [1, 2, 3];
      return {
        sheet,
        header,
        rowNumbers,
        rows: rowNumbers.map((row) => header.map((_label, column) => display.get(`${row}:${column}`) ?? "")),
        columnCount: header.length,
        dataColumnCount: 2,
        totalRows: 3,
        headingRow: false,
        canRestructure: false,
        locked: [],
        lockedCells: new Set(),
        notes: new Map(),
      };
    },
    edit: async (_sheet, cells) => {
      for (const cell of cells) {
        probe(`${state.id}:edit:${cell.row}:${cell.column}:${cell.input}`)();
        display.set(`${cell.row}:${cell.column}`, cell.input);
      }
      return { status: "changed", bytes: new Uint8Array([4, 5, 6]), patches: null, unsupported: 0, previous: [] };
    },
    restore: noChange,
    restoreBytes: async (bytes) => ({ bytes, previousBytes: freshBytes(), patches: null, unsupported: 0 }),
    restructure: async () => ({ bytes: freshBytes(), previousBytes: freshBytes(), patches: null, unsupported: 0 }),
    seen: async () => [],
    close: probe(`${state.id}:close`),
  };
}

function Frame({ state }: { state: OfficeArtifactState }) {
  let reads = 0;
  let bytes = freshBytes();
  const readPreview = async (): Promise<NativeOfficePreview | null> => {
    if (state.branch === "unreadable") return null;
    if (state.branch === "parse-error") throw new Error("Not a document");
    if (state.branch.startsWith("book")) return { kind: "workbook", bytes, book: fixtureBook(state) };
    return { kind: "page", html: pageHtml, slideCount: state.slides ?? null };
  };
  return (
    <View testID={state.id} class="relative" style={{ width: state.width, height: state.height, direction: state.direction }}>
      <OfficeArtifact
        testID={state.id}
        name={state.name}
        path={state.path}
        sizeBytes={state.sizeBytes}
        loadBytes={async () => {
          probe(`${state.id}:read`)();
          reads++;
          if (state.branch === "loading") return new Promise(() => undefined);
          if (state.branch === "read-failed" || (state.branch === "retry" && reads === 1)) throw new Error("Read failed");
          return bytes;
        }}
        readPreview={readPreview}
        actions={<Button testID={`${state.id}-download`} label="Save file" onPress={probe(`${state.id}:download`)} />}
        onSave={state.canSave ? async (path, next) => {
          probe(`${state.id}:write:${path}:${Array.from(next).join(",")}`)();
          bytes = next;
          return true;
        } : undefined}
      />
    </View>
  );
}

export function OfficeArtifactFixture() {
  const translated = host.params.locale === "ar";
  const ready = signal(!translated);
  if (translated) void showLocale("ar").then(() => ready.set(true));
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {ready() ? officeArtifactStates.map((state) => <Frame state={state} />) : null}
    </View>
  );
}
