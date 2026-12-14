import { useState } from "react";

import { Button } from "@/components/ui/button";
import { TableArtifact, TableGrid } from "@/components/views/files/previews/TableArtifact";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { bulkTable, tableArtifactStates, tableDetails, tablePasteSample, tableWideHeader } from "../../../src/ui/table-artifact.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function TableCase({ state }: { state: (typeof tableArtifactStates)[number] }) {
  const { t } = useI18n();
  const [content, setContent] = useState(state.content ?? "");
  const ids = (root: HTMLElement) => {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const table = frame?.querySelector(`[data-testid="${state.id}"]`);
    table?.firstElementChild?.setAttribute("data-testid", `${state.id}-meta`);
    table?.querySelector('[role="grid"]')?.setAttribute("data-testid", `${state.id}-grid`);
    table?.querySelector(`[aria-label="${t("filesView.artifact.table.search")}"][type="button"]`)?.setAttribute("data-testid", `${state.id}-search`);
    table?.querySelector("input")?.setAttribute("data-testid", `${state.id}-search-field`);
    table?.querySelector("textarea")?.setAttribute("data-testid", `${state.id}-editor`);
    table?.querySelector(`[aria-label="${t("filesView.artifact.table.chart")}"]`)?.setAttribute("data-testid", `${state.id}-chart`);
    table?.querySelector(".max-h-80")?.setAttribute("data-testid", `${state.id}-chart-panel`);
    if (state.id === "table-artifact-empty") table?.lastElementChild?.setAttribute("data-testid", `${state.id}-empty`);
    const hasGutter = state.grid !== "wide";
    table?.querySelectorAll<HTMLTableCellElement>("thead tr:first-child th").forEach((header, column) => {
      if (hasGutter && column === 0) return;
      const index = column - Number(hasGutter);
      header.querySelector("button")?.setAttribute("data-testid", `${state.id}-heading-${index}`);
      header.querySelector('[role="separator"]')?.setAttribute("data-testid", `${state.id}-resize-${index}`);
    });
    table?.querySelectorAll<HTMLTableRowElement>("tr").forEach((row, index) => {
      if (index === 0 || row.cells.length === 0) return;
      Array.from(row.cells).slice(0, -1).forEach((cell, column) => {
        const id = hasGutter && column === 0 ? `row-${index - 1}` : `cell-${index - 1}-${column - Number(hasGutter)}`;
        cell.setAttribute("data-testid", `${state.id}-${id}`);
      });
    });
    const focused = document.activeElement?.closest("[data-testid$='-frame']");
    if (focused === frame || frame?.querySelector("[data-selected-cell]")) {
      const comment = document.querySelector(`[title="${t("chat.textSelection.title.commentOnSelection")}"]`);
      comment?.setAttribute("data-testid", `${state.id}-comment-button`);
      comment?.closest(".fixed")?.setAttribute("data-testid", `${state.id}-comment`);
    }
  };
  const diskChange = (replaceEdited: boolean) => setContent((previous) => {
    const disk = previous.replace(/water,([^,\n]*),[^,\n]*/g, "water,$1,75");
    return replaceEdited ? disk.replace("tea,2.20", "tea,2.50") : disk;
  });
  const seedBulk = (rows: number) => {
    const bulk = bulkTable(rows);
    setContent(bulk.content);
    void navigator.clipboard.writeText(bulk.clipboard);
  };
  return (
    <div data-testid={`${state.id}-frame`} dir={state.direction ?? "ltr"} className="flex flex-col" style={{ width: state.width, height: state.height }}>
      <div className="min-h-0 flex-1">
        <Tag id={state.id}>
          {state.grid === "details" ? (
            <TableGrid
              {...tableDetails}
              tableId={state.id}
              hrefOf={(row, column) => row === 2 && column === 0 ? "https://example.com/tea" : undefined}
              describeCell={(row, column) => `תא ${row + 1}:${column + 1}`}
              actions={<Button data-testid={`${state.id}-action`} variant="ghost" size="sm">פעולה</Button>}
            />
          ) : state.grid === "wide" ? (
            <TableGrid tableId={state.id} header={tableWideHeader} rows={[tableWideHeader]} columnCount={tableWideHeader.length} sizeBytes={null} totalRows={1} />
          ) : (
            <TableArtifact
              path={`${state.id}.csv`}
              delimiter=","
              sizeBytes={state.size ?? null}
              content={content}
              onContentChange={state.editable ? setContent : undefined}
            />
          )}
        </Tag>
      </div>
      {state.id === "table-artifact-editable" ? (
        <div className="flex h-12 shrink-0 flex-col">
          <div className="flex h-6">
            <Button size="xs" variant="ghost" data-testid="table-artifact-disk" onClick={() => diskChange(false)}>Change stock</Button>
            <Button size="xs" variant="ghost" data-testid="table-artifact-disk-same-cell" onClick={() => diskChange(true)}>Change price and stock</Button>
            <Button size="xs" variant="ghost" data-testid="table-artifact-paste-block" onClick={() => void navigator.clipboard.writeText(tablePasteSample)}>Copy sample</Button>
          </div>
          <div className="flex h-6">
            <Button size="xs" variant="ghost" data-testid="table-artifact-bulk-250" onClick={() => seedBulk(250)}>Copy 500 rows</Button>
            <Button size="xs" variant="ghost" data-testid="table-artifact-bulk-1000" onClick={() => seedBulk(1000)}>Copy 2,000 rows</Button>
          </div>
        </div>
      ) : null}
      <Tagger apply={ids} />
    </div>
  );
}

export function TableArtifactFixture() {
  return (
    <I18nProvider>
      <div className="flex w-[1140px] flex-wrap items-start gap-3 bg-background p-4 text-foreground">
        {tableArtifactStates.map((state) => <TableCase key={state.id} state={state} />)}
        <PortalsInFixture />
      </div>
    </I18nProvider>
  );
}
