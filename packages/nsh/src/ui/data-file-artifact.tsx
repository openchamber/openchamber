import { computed, effect, keymap, signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { DEFAULT_TABLE_ROW_CAP } from "@/components/views/files/previews/delimitedText";

import { t } from "../lib/i18n";
import { BinaryArtifact } from "./binary-artifact";
import { Button } from "./button";
import { ContentLoadingState } from "./content-state";
import { rowTooltip } from "./row-tooltip";
import { Select } from "./select";
import { TableGrid } from "./table-artifact";
import { Textarea } from "./textarea";
import { Tooltip } from "./tooltip";

export type ReadPieces = (path: string, signal: AbortSignal, onPiece: (bytes: Uint8Array<ArrayBuffer>) => Promise<void>) => Promise<void>;

export type DataArtifactTable = {
  columns: string[];
  rows: string[][];
  totalRows: number;
  columnCount?: number;
  dataColumnCount?: number;
};

export type DataArtifactSort = { column: number; direction: "ascending" | "descending" };

export type SqliteDocument = {
  tables: string[];
  staleWal: boolean;
  selectAll: (table: string) => string;
  query: (args: { query: string; columns: string[]; sort: DataArtifactSort | null; rowCap: number; signal: AbortSignal }) => Promise<DataArtifactTable>;
  close: () => Promise<void> | void;
};

export type DataFileDocument = { status: "sqlite"; document: SqliteDocument } | { status: "table"; table: DataArtifactTable } | { status: "unsupported" };
export type OpenDataFileDocument = (args: { path: string; readPieces: ReadPieces; rowCap: number; signal: AbortSignal }) => Promise<DataFileDocument>;
type Opened = DataFileDocument | { status: "loading" } | { status: "failed" };

export type DataFileArtifactProps = {
  name: string;
  path: string;
  sizeBytes: number | null;
  readPieces: ReadPieces;
  actions?: JSX.Element;
  openDocument?: OpenDataFileDocument;
  defaultQueryOpen?: boolean;
  testID?: string;
};

const PRESSED = "bg-interactive-selection text-interactive-selection-foreground hover:bg-interactive-selection";

function SqliteView(props: { path: string; document: SqliteDocument; sizeBytes: number | null; defaultQueryOpen?: boolean; testID?: string }) {
  const table = signal(props.document.tables[0] ?? "");
  const query = signal("");
  const queryOpen = signal(props.defaultQueryOpen ?? false);
  const result = signal<DataArtifactTable | null>(null);
  const error = signal("");
  const running = signal(false);
  const fieldFocused = signal(false);
  const shownQuery = signal("");
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const defaultQuery = () => table() ? props.document.selectAll(table()) : "SELECT * FROM ...";
  let pending: AbortController | undefined;

  const show = async (statement: string, sort: DataArtifactSort | null = null) => {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    running.set(true);
    try {
      const rows = await props.document.query({
        query: statement, columns: result()?.columns ?? [], sort, rowCap: DEFAULT_TABLE_ROW_CAP, signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      shownQuery.set(statement);
      result.set(rows);
      error.set("");
    } catch (cause) {
      if (!controller.signal.aborted) error.set(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (!controller.signal.aborted) running.set(false);
    }
  };
  effect(() => {
    const selected = table();
    if (selected) {
      const statement = props.document.selectAll(selected);
      untracked(() => { void show(statement); });
    }
  });
  effect(() => () => pending?.abort());
  const closeQuery = () => {
    queryOpen.set(false);
    fieldFocused.set(false);
    if (result()) error.set("");
  };
  effect(() => {
    if (!fieldFocused() || !queryOpen()) return;
    const submit = () => { void show(query()); };
    return keymap.bind({
      "meta+enter": submit,
      "ctrl+enter": submit,
    }, { when: "always" });
  });
  const actions = (
    <>
      <Tooltip content={t("contextTooltips.files.writeQuery")}>
        <Button
          testID={id("query-toggle")}
          variant="ghost"
          size="sm"
          pressed={queryOpen()}
          class={queryOpen() ? PRESSED : undefined}
          label={t("filesView.artifact.data.query")}
          onPress={() => queryOpen() ? closeQuery() : queryOpen.set(true)}
        />
      </Tooltip>
      {props.document.tables.length > 1 ? (
        <Tooltip content={t("contextTooltips.files.chooseTable")}>
          <Select
            testID={id("table-select")}
            label={t("filesView.artifact.data.table")}
            options={props.document.tables.map((name) => ({ value: name, title: name }))}
            value={table()}
            onValueChange={table.set}
            triggerClass="max-w-48"
          />
        </Tooltip>
      ) : null}
    </>
  );
  const gridKey = computed(() => `${table()}:${result()?.columns.join(",")}`);
  const sort = () => {
    const rows = result();
    return rows && rows.totalRows > rows.rows.length
      ? (next: DataArtifactSort | null) => { void show(shownQuery(), next); }
      : undefined;
  };
  const grid = computed(() => {
    gridKey();
    return untracked(() => (
      <TableGrid
        testID={id("table")}
        tableId={`${props.path}#${table()}`}
        header={result()?.columns ?? []}
        rows={result()?.rows ?? []}
        columnCount={result()?.columns.length ?? 0}
        totalRows={result()?.totalRows ?? 0}
        sizeBytes={props.sizeBytes}
        commentTarget={{ fileLabel: props.path, place: `Table "${table()}"` }}
        status={props.document.staleWal ? t("filesView.artifact.data.walPending") : undefined}
        onSort={sort()}
        actions={actions}
      />
    ));
  });
  const firstRead = computed(() => !result() && !error());
  return () => firstRead() ? (
    <ContentLoadingState testID={id("loading")} label={t("filesView.artifact.state.loading")} />
  ) : (
    <View class="h-full min-h-0 flex-1">
      {queryOpen() ? (
        <View testID={id("query-panel")} class="gap-2 border-b border-edge-muted p-2">
          <View onFocusIn={() => fieldFocused.set(true)} onFocusOut={() => fieldFocused.set(false)} style={{ direction: "ltr" }}>
            <Textarea
              testID={id("query")}
              value={query()}
              onChange={query.set}
              onEscape={closeQuery}
              placeholder={defaultQuery()}
              accessibilityLabel={t("filesView.artifact.data.query")}
              resizeLabel={t("textarea.resizeHandleAria")}
              class="font-mono"
            />
          </View>
          <View class="flex-row items-center gap-2">
            <Tooltip content={t("contextTooltips.files.runQuery")}>
              <Button testID={id("run")} size="sm" label={t("filesView.artifact.data.run")} disabled={!query().trim() || running()} onPress={() => { void show(query()); }} />
            </Tooltip>
            <View class="min-w-0 flex-1" tooltip={error() ? rowTooltip(<Text>{error()}</Text>) : undefined}>
              <Text testID={id("query-error")} class="truncate text-start text-[12.5px] leading-[18px] text-status-error">{error()}</Text>
            </View>
            <Tooltip content={t("contextTooltips.files.closeQuery")}>
              <Button testID={id("cancel")} variant="ghost" size="sm" label={t("settings.common.actions.cancel")} onPress={closeQuery} />
            </Tooltip>
          </View>
        </View>
      ) : null}
      <View class="min-h-0 flex-1">{grid}</View>
    </View>
  );
}

export function DataFileArtifact(props: DataFileArtifactProps) {
  const state = signal<Opened>({ status: "loading" });
  effect(() => {
    const { path, readPieces, openDocument } = props;
    const controller = new AbortController();
    let sqlite: SqliteDocument | undefined;
    const close = (document: SqliteDocument) => { void Promise.resolve().then(() => document.close()).catch(() => {}); };
    state.set({ status: "loading" });
    if (!openDocument) {
      state.set({ status: "failed" });
      return;
    }
    void openDocument({ path, readPieces, rowCap: DEFAULT_TABLE_ROW_CAP, signal: controller.signal }).then(
      (opened) => {
        if (controller.signal.aborted) {
          if (opened.status === "sqlite") close(opened.document);
          return;
        }
        if (opened.status === "sqlite") sqlite = opened.document;
        state.set(opened);
      },
      () => { if (!controller.signal.aborted) state.set({ status: "failed" }); },
    );
    return () => {
      controller.abort();
      if (sqlite) close(sqlite);
    };
  });
  return () => {
    const opened = state();
    return (
      <View testID={props.testID} class="h-full min-h-0">
        {opened.status === "loading" ? (
          <ContentLoadingState testID={props.testID ? `${props.testID}-loading` : undefined} label={t("filesView.artifact.state.loading")} />
        ) : opened.status === "failed" ? (
          <BinaryArtifact name={props.name} path={props.path} sizeBytes={props.sizeBytes} download={props.actions} description={t("filesView.artifact.data.unreadable")} />
        ) : opened.status === "unsupported" ? (
          <BinaryArtifact name={props.name} path={props.path} sizeBytes={props.sizeBytes} download={props.actions} />
        ) : opened.status === "sqlite" ? (
          <SqliteView path={props.path} document={opened.document} sizeBytes={props.sizeBytes} defaultQueryOpen={props.defaultQueryOpen} testID={props.testID} />
        ) : (
          <TableGrid
            tableId={props.path}
            header={opened.table.columns}
            rows={opened.table.rows}
            columnCount={opened.table.columnCount ?? opened.table.columns.length}
            dataColumnCount={opened.table.dataColumnCount}
            totalRows={opened.table.totalRows}
            sizeBytes={props.sizeBytes}
            commentTarget={{ fileLabel: props.path }}
          />
        )}
      </View>
    );
  };
}
