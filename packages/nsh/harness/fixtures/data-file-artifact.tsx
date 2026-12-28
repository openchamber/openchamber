import { host, platform, signal, View } from "nsh";

import { parseDelimitedText } from "@/components/views/files/previews/delimitedText";

import { Button } from "../../src/ui/button";
import { DataFileArtifact } from "../../src/ui/data-file-artifact";
import type { DataFileArtifactProps, OpenDataFileDocument } from "../../src/ui/data-file-artifact";
import {
  dataFileArtifactCases, dataFileArtifactColumns, dataFileArtifactStates, dataFileCsv, dataFileErrorQuery, dataFileRows, dataFileSampleQuery,
} from "../../src/ui/data-file-artifact.states";
import type { DataFileArtifactState } from "../../src/ui/data-file-artifact.states";
import { probe } from "../probe";

function FixtureFile({ state }: { state: DataFileArtifactState }) {
  const { id, kind } = state;
  const path = signal(state.path);
  const readPieces: DataFileArtifactProps["readPieces"] = async (name, _signal, onPiece) => {
    probe(`${id}:load:${name}`)();
    if (kind === "loading") return new Promise<void>(() => {});
    if (kind === "failed") throw new Error("Unreadable");
    await onPiece(Uint8Array.from(new TextEncoder().encode(dataFileCsv)));
  };
  const openDocument: OpenDataFileDocument = async (args) => {
    let text = "";
    await args.readPieces(args.path, args.signal, async (bytes) => { text += new TextDecoder().decode(bytes); });
    if (kind !== "sqlite" || args.path.endsWith("/replacement.csv")) {
      const next = parseDelimitedText(text, ",", args.rowCap);
      return { status: "table", table: { ...next, columns: next.header } };
    }
    return { status: "sqlite", document: {
      tables: state.tables ?? [],
      staleWal: Boolean(state.staleWal),
      selectAll: (table) => `SELECT * FROM "${table}"`,
      query: async ({ query, sort, columns, rowCap, signal }) => {
        probe(`${id}:query:${query}:${sort?.column ?? "none"}:${sort?.direction ?? "none"}:${columns.join(",")}:${rowCap}`)();
        if (query === "SELECT pending") {
          return new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("Cancelled")), { once: true }));
        }
        if (query === dataFileErrorQuery || state.tables?.[0] === "broken") throw new Error("no such table: missing_table");
        if (query === dataFileSampleQuery) return { columns: ["name"], rows: [["Order B"], ["Order A"]], totalRows: 2 };
        if (state.truncated) {
          const rows = Array.from({ length: rowCap }, (_, index) => [String(sort?.direction === "descending" ? rowCap + 1 - index : index + 1)]);
          return { columns: ["value"], rows, totalRows: rowCap + 1 };
        }
        const rows = query === 'SELECT * FROM "returns"' ? [["Return A", "2"]] : dataFileRows;
        return { columns: ["name", "amount"], rows, totalRows: rows.length };
      },
      close: () => probe(`${id}:closed:${args.path}`)(),
    } };
  };
  return (
    <View class="min-h-0 flex-1">
      <Button testID={`${id}-replace`} label="Switch file" variant="ghost" size="xs" onPress={() => path.set("/workspace/replacement.csv")} />
      <View class="min-h-0 flex-1">
        <DataFileArtifact
          testID={id}
          name={state.name}
          path={path()}
          sizeBytes={state.sizeBytes}
          readPieces={readPieces}
          openDocument={openDocument}
          defaultQueryOpen={state.showQuery}
          actions={<Button testID={`${id}-download`} label="Download file" size="xs" onPress={probe(`${id}:download`)} />}
        />
      </View>
    </View>
  );
}

export function DataFileArtifactFixture() {
  const selected = dataFileArtifactStates.find(({ id }) => id === host.params.case);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start flex-row items-start bg-background text-foreground">
      {dataFileArtifactColumns(dataFileArtifactCases(selected?.id)).map((column) => (
        <View class="items-start">
          {column.map((state) => (
            <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
              <FixtureFile state={state} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
