import { Clipboard, signal, Storage, View } from "nsh";

import { Button } from "../../src/ui/button";
import { TableArtifact, TableGrid } from "../../src/ui/table-artifact";
import type { TableCellHelpers } from "../../src/ui/table-cell-helpers";
import { bulkTable, tableArtifactStates, tableDetails, tablePasteSample, tableWideHeader } from "../../src/ui/table-artifact.states";
import { probe } from "../probe";

const tableCells = {
  columnValues: (values) => [...values].sort(),
  cellParts: (text, href) => [{ text, href }],
  sortedRowOrder: (rows, column, direction, pinned) => {
    const body = rows.slice(pinned).map((_, index) => index + pinned);
    const ordered = body.filter((index) => rows[index]?.[column]).sort((a, b) => {
      const left = rows[a]?.[column] ?? "";
      const right = rows[b]?.[column] ?? "";
      const order = column === 0 ? left.localeCompare(right) : Number(left) - Number(right);
      return direction === "ascending" ? order : -order;
    });
    return [...rows.slice(0, pinned).map((_, index) => index), ...ordered, ...body.filter((index) => !rows[index]?.[column])];
  },
  selectionSummary: (values) => {
    const filled = values.filter(Boolean);
    if (filled.length === 0) return null;
    const numbers = filled.map(Number).filter(Number.isFinite);
    const sum = numbers.reduce((total, value) => total + value, 0);
    return { count: filled.length, sum: numbers.length ? String(sum) : "", average: numbers.length ? String(sum / numbers.length) : "" };
  },
  chartProgram: (rows, headings) => {
    if (headings.join() !== "price,stock" || rows.length !== 4) return null;
    return 'root = Stack([chart])\nchart = BarChart(["1", "2", "3", "4"], [s0, s1])\ns0 = Series("price", [2,3.5,1.5,2.8])\ns1 = Series("stock", [40,25,90,12])';
  },
  fromTsv: (text) => text.split("\n").map((record) => record.split("\t")),
  toTsv: (rows) => rows.map((row) => row.join("\t")).join("\n"),
} satisfies TableCellHelpers;

function TableCase({ state }: { state: (typeof tableArtifactStates)[number] }) {
  const content = signal(state.content ?? "");
  const storageKey = `content:${state.id}`;
  const update = (next: string) => {
    probe(`${state.id}:edit`)();
    content.set(next);
    void Storage.setItem(storageKey, next);
  };
  const diskChange = (replaceEdited: boolean) => {
    const disk = content().replace(/water,([^,\n]*),[^,\n]*/g, "water,$1,75");
    const next = replaceEdited ? disk.replace("tea,2.20", "tea,2.50") : disk;
    content.set(next);
    void Storage.setItem(storageKey, next);
  };
  const seedBulk = (rows: number) => {
    const bulk = bulkTable(rows);
    content.set(bulk.content);
    void Clipboard.writeText(bulk.clipboard);
  };
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction ?? "ltr" }}>
      <View class="min-h-0 flex-1">
        {state.grid === "details" ? (
          <TableGrid
            {...tableDetails}
            tableId={state.id}
            testID={state.id}
            hrefOf={(row, column) => row === 2 && column === 0 ? "https://example.com/tea" : undefined}
            describeCell={(row, column) => `תא ${row + 1}:${column + 1}`}
            onSeen={(keys) => probe(`seen:${keys.join()}`)()}
            openExternalUrl={(url) => probe(`open:${url}`)()}
            actions={<Button testID={`${state.id}-action`} variant="ghost" size="sm" label="פעולה" onPress={probe("details-action")} />}
            cells={tableCells}
          />
        ) : state.grid === "wide" ? (
          <TableGrid
            tableId={state.id}
            testID={state.id}
            header={tableWideHeader}
            rows={[tableWideHeader]}
            columnCount={tableWideHeader.length}
            sizeBytes={null}
            totalRows={1}
            cells={tableCells}
          />
        ) : (
          <TableArtifact
            path={`${state.id}.csv`}
            testID={state.id}
            delimiter=","
            sizeBytes={state.size ?? null}
            content={content()}
            onContentChange={state.editable ? update : undefined}
            cells={tableCells}
          />
        )}
      </View>
      {state.id === "table-artifact-editable" ? (
        <View class="h-12 shrink-0 flex-col">
          <View class="h-6 flex-row">
            <Button size="xs" variant="ghost" label="Change stock" testID="table-artifact-disk" onPress={() => diskChange(false)} />
            <Button size="xs" variant="ghost" label="Change price and stock" testID="table-artifact-disk-same-cell" onPress={() => diskChange(true)} />
            <Button size="xs" variant="ghost" label="Copy sample" testID="table-artifact-paste-block" onPress={() => void Clipboard.writeText(tablePasteSample)} />
          </View>
          <View class="h-6 flex-row">
            <Button size="xs" variant="ghost" label="Copy 500 rows" testID="table-artifact-bulk-250" onPress={() => seedBulk(250)} />
            <Button size="xs" variant="ghost" label="Copy 2,000 rows" testID="table-artifact-bulk-1000" onPress={() => seedBulk(1000)} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function TableArtifactFixture() {
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground w-[1140px]">
      {tableArtifactStates.map((state) => <TableCase state={state} />)}
    </View>
  );
}
