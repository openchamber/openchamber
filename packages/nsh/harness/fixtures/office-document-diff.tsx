import { host, Scroll, Text, View } from "nsh";

import { cellKey, type BookCell, type WorkbookDocument } from "@/components/views/files/previews/workbook/model";
import { diffWorkbooks } from "@/components/views/files/previews/workbook/workbookDiff";

import { locale, showLocale } from "../../src/lib/i18n";
import { OfficeDocumentDiff } from "../../src/ui/office-document-diff";
import type { OfficeDocumentDiffProps } from "../../src/ui/office-document-diff";
import {
  loadingDocumentName,
  officeDocumentDiffFixtureLocale,
  officeDocumentDiffStates,
  officeDocumentDiffTextFrame,
  officeDocumentDiffTruncatedState,
} from "../../src/ui/office-document-diff.states";
import type { OfficeDocumentDiffState, WorkbookSheetFixture } from "../../src/ui/office-document-diff.states";

function workbook(sheets: readonly WorkbookSheetFixture[]): WorkbookDocument {
  return {
    sheets: sheets.map(({ name, cells }) => ({
      name,
      rowCount: Math.max(0, ...cells.map(([row]) => row)),
      columnCount: Math.max(0, ...cells.map(([, column]) => column + 1)),
      cells: new Map(cells.map(([row, column, value]): [string, BookCell] => [
        cellKey(row, column), { row, column, kind: "text", raw: value, display: value },
      ])),
      locked: new Set(),
      protected: false,
    })),
    definedNames: [],
    date1904: false,
    write: async () => new Uint8Array(),
    canRestructure: () => false,
    restructure: async () => new Uint8Array(),
  };
}

function diffInputs({ preview }: OfficeDocumentDiffState): Omit<OfficeDocumentDiffProps, "renderText" | "testID"> {
  switch (preview.kind) {
    case "loading":
      return { filePath: loadingDocumentName, original: preview.original, modified: "", comparison: { kind: "loading" } };
    case "failed":
      return { filePath: "damaged.docx", original: "!", modified: "" };
    case "empty-workbook":
      return { filePath: "budget.ods", original: "", modified: "" };
    case "document":
      return { filePath: "plan.docx", original: preview.original, modified: preview.modified };
    case "workbook":
      return {
        filePath: "budget.ods",
        original: "",
        modified: "",
        comparison: { kind: "sheets", sheets: diffWorkbooks(workbook(preview.before), workbook(preview.after)) },
      };
  }
}

function Frame({ state }: { state: OfficeDocumentDiffState }) {
  const { id, width, height, direction } = state;
  const diff = (
    <OfficeDocumentDiff
      testID={id}
      {...diffInputs(state)}
      renderText={({ original, modified }) => (
        <View testID={id}>
          {original === "" ? null : <Text testID={`${id}-original`} class={officeDocumentDiffTextFrame}>{original.trimEnd()}</Text>}
          {modified === "" ? null : <Text testID={`${id}-modified`} class={officeDocumentDiffTextFrame}>{modified.trimEnd()}</Text>}
        </View>
      )}
    />
  );
  return (
    <View testID={`${id}-frame`} class="shrink-0" style={{ width, height, direction }}>
      {state === officeDocumentDiffTruncatedState
        ? <Scroll class="h-full" scrollbar={false} contentOffset={{ y: 54_100 }}>{diff}</Scroll>
        : diff}
    </View>
  );
}

export function OfficeDocumentDiffFixture() {
  const language = host.params.locale === "en" ? "en" : officeDocumentDiffFixtureLocale;
  if (locale() !== language) void showLocale(language);
  const states = host.params.unit === officeDocumentDiffTruncatedState.id
    ? [officeDocumentDiffTruncatedState]
    : officeDocumentDiffStates.filter((state) => state !== officeDocumentDiffTruncatedState);
  return () => locale() === language ? (
    <View testID="fixture" class="self-start items-start flex-row gap-3 bg-background p-4 text-foreground antialiased">
      {Array.from({ length: Math.ceil(states.length / 4) }, (_, index) => (
        <View class="items-start gap-3">
          {states.slice(index * 4, (index + 1) * 4).map((state) => <Frame state={state} />)}
        </View>
      ))}
    </View>
  ) : null;
}
