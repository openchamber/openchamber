import { useCallback, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { DataFileArtifact } from "@/components/views/files/previews/DataFileArtifact";
import { openSqlite, quoteSqlName } from "@/components/views/files/previews/dataFiles";
import { DEFAULT_TABLE_ROW_CAP } from "@/components/views/files/previews/delimitedText";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { dataFileArtifactCases, dataFileArtifactColumns, dataFileCsv } from "../../../src/ui/data-file-artifact.states";
import type { DataFileArtifactState } from "../../../src/ui/data-file-artifact.states";
import { Tagger } from "./tag";

const cases = () => dataFileArtifactCases(new URLSearchParams(location.search).get("case") ?? undefined);

async function loadFixtureBytes(state: DataFileArtifactState, path: string) {
  if (path.endsWith("-wal")) {
    if (!state.staleWal) throw new Error("No write-ahead log");
    return new Uint8Array([1, 2, 3]);
  }
  if (state.kind === "loading") return new Promise<Uint8Array<ArrayBuffer>>(() => {});
  if (state.kind === "failed") throw new Error("Unreadable");
  if (state.kind !== "sqlite" || path.endsWith("/replacement.csv")) return new TextEncoder().encode(dataFileCsv);
  const database = await openSqlite(new Uint8Array());
  try {
    for (const table of state.tables ?? []) {
      const identifier = quoteSqlName(table);
      if (table === "broken") {
        database.run(`CREATE VIEW ${identifier} AS SELECT * FROM missing_table`);
      } else if (state.truncated) {
        database.run(`CREATE VIEW ${identifier} AS WITH RECURSIVE seq(value) AS (
          VALUES(1) UNION ALL SELECT value+1 FROM seq WHERE value<=${DEFAULT_TABLE_ROW_CAP}
        ) SELECT value FROM seq`);
      } else {
        database.run(`CREATE TABLE ${identifier} (name TEXT, amount INTEGER)`);
        for (const row of table === "returns" ? [["Return A", 2]] : [["Order A", 8], ["Order B", 13]]) {
          database.run(`INSERT INTO ${identifier} VALUES (?, ?)`, row);
        }
      }
    }
    return Uint8Array.from(database.export());
  } finally {
    database.close();
  }
}

function FixtureFile({ state }: { state: DataFileArtifactState }) {
  const { t } = useI18n();
  const { id } = state;
  const [path, setPath] = useState(state.path);
  const root = useRef<HTMLDivElement>(null);
  const loadBytes = useCallback((name: string) => loadFixtureBytes(state, name), [state]);
  useEffect(() => {
    if (!state.showQuery || !root.current) return;
    const node = root.current;
    const open = () => {
      const button = [...node.querySelectorAll("button")].find((candidate) => (
        candidate.textContent?.trim() === t("filesView.artifact.data.query") && candidate.getAttribute("aria-pressed") === "false"
      ));
      if (button) {
        observer.disconnect();
        button.click();
      }
    };
    const observer = new MutationObserver(open);
    observer.observe(node, { childList: true, subtree: true });
    open();
    return () => observer.disconnect();
  }, [state.showQuery, t]);
  return (
    <div ref={root} className="flex min-h-0 flex-1 flex-col">
      <Button data-testid={`${id}-replace`} variant="ghost" size="xs" onClick={() => setPath("/workspace/replacement.csv")}>Switch file</Button>
      <div className="min-h-0 flex-1">
        <DataFileArtifact
          name={state.name}
          path={path}
          sizeBytes={state.sizeBytes}
          loadBytes={loadBytes}
          actions={<Button data-testid={`${id}-download`} size="xs">Download file</Button>}
        />
      </div>
    </div>
  );
}

function TagActions() {
  const { t } = useI18n();
  return <Tagger apply={(root) => {
    for (const { id } of cases()) {
      const view = root.querySelector(`[data-testid="${id}-replace"]`)?.nextElementSibling?.firstElementChild;
      view?.setAttribute("data-testid", id);
      const textarea = view?.querySelector("textarea");
      textarea?.setAttribute("data-testid", `${id}-query-field`);
      const labels = [
        ["query-toggle", t("filesView.artifact.data.query")],
        ["run", t("filesView.artifact.data.run")],
        ["cancel", t("settings.common.actions.cancel")],
        ["table-select", t("filesView.artifact.data.table")],
      ];
      const buttons = [...(view?.querySelectorAll("button") ?? [])];
      for (const [part, label] of labels) {
        const button = buttons.find((element) => element.getAttribute("aria-label") === label || element.textContent?.trim() === label);
        button?.setAttribute("data-testid", `${id}-${part}`);
      }
    }
  }} />;
}

export function DataFileArtifactFixture() {
  return (
    <I18nProvider>
      <TagActions />
      <div className="flex items-start bg-background text-foreground">
        {dataFileArtifactColumns(cases()).map((column, index) => (
          <div key={index}>
            {column.map((state) => (
              <div key={state.id} data-testid={`${state.id}-frame`} style={{ width: state.width, height: state.height }} dir={state.direction} className="flex flex-col">
                <FixtureFile state={state} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
