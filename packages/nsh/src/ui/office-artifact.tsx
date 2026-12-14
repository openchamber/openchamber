import { computed, effect, signal, Text, untracked, View, WebView } from "nsh";
import type { JSX, ViewRef } from "nsh";
import { z } from "zod";

import { formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import { readOfficePreviewLocal } from "../lib/office-workbook-local";
import type { SheetView, WorkbookBook } from "@/components/views/files/previews/documentClient";
import type { BookChange, BookEdit, CellPatch } from "@/components/views/files/previews/documentProtocol";
import type { OfficePreview } from "@/components/views/files/previews/officeDocument";
import { cellKey } from "@/components/views/files/previews/workbook/model";
import type { StructureChange } from "@/components/views/files/previews/workbook/model";
import type { CellInput, CellRestore } from "@/components/views/files/previews/workbook/workbookSession";

import { t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { BinaryArtifact } from "./binary-artifact";
import { Button } from "./button";
import { ContentLoadingState, ContentState } from "./content-state";
import { Icon } from "./icon";
import { QuoteCommentMenu } from "./quote-comment-menu";
import { Select } from "./select";
import { TableGrid, type TableEditing } from "./table-artifact";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

type Bytes = Uint8Array<ArrayBuffer>;
export type OfficeWorkbook = Pick<WorkbookBook, "opened" | "layout" | "edit" | "restore" | "restoreBytes" | "restructure" | "seen" | "close">;
export type NativeOfficePreview = Extract<OfficePreview, { kind: "page" }> | { kind: "workbook"; book: OfficeWorkbook; bytes: Bytes };
type SaveStatus = "idle" | "saving" | "saved" | "failed";
type HistoryEdit = { sheet: number; cells: CellRestore[] } | { sheet: number; bytes: Bytes };
type LoadState =
  | { status: "loading" | "read-failed" | "unreadable" }
  | { status: "ready"; preview: NativeOfficePreview; queue: { current: Promise<void> } };
type WorkbookInputs = {
  patchSheetView?: (view: SheetView, patches: CellPatch[], allowEdge?: boolean) => SheetView | null;
  table?: Pick<Parameters<typeof TableGrid>[0], "cells" | "widthMemory" | "commentDraft">;
  openExternalUrl?: (url: string) => void;
};

export type OfficeArtifactProps = WorkbookInputs & {
  name: string;
  path: string;
  sizeBytes: number | null;
  loadBytes: (path: string, signal: AbortSignal) => Promise<Bytes>;
  actions?: JSX.Element;
  onSave?: (path: string, bytes: Bytes) => Promise<boolean>;
  readPreview?: (name: string, path: string, bytes: Bytes) => Promise<NativeOfficePreview | null>;
  quoteComment?: Pick<Parameters<typeof QuoteCommentMenu>[0], "draftTarget" | "addDraft" | "focusChatInput">;
  testID?: string;
};

const part = (id: string | undefined, name: string) => id ? `${id}-${name}` : undefined;
const linkMessage = "openchamber-office-link";
const selectionMessage = "openchamber-office-selection";
const messageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal(linkMessage), url: z.string() }),
  z.object({ type: z.literal(selectionMessage), text: z.string(), place: z.string(), x: z.number(), y: z.number() }),
]);

export function officePreviewDocument(html: string, name: string): string {
  const attribute = (value: string) => value.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const nonce = crypto.randomUUID();
  const frameNonce = /<script nonce="([a-f0-9-]{36})">/i.exec(html)?.[1];
  const scripts = frameNonce ? `'nonce-${nonce}' 'nonce-${frameNonce}'` : `'nonce-${nonce}'`;
  const policy = `default-src 'none'; frame-src about:; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src ${scripts}`;
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`
    + `<style>html,body{margin:0;width:100%;height:100%}iframe{display:block;border:0;width:100%;height:100%;color-scheme:normal}</style>`
    + `<iframe id="office-preview" sandbox="allow-scripts" title="${attribute(name)}" srcdoc="${attribute(html)}"></iframe>`
    + `<script nonce="${nonce}">const frame=document.getElementById('office-preview');`
    + `addEventListener('message',event=>{if(event.source===frame.contentWindow&&event.origin==='null')window.nsh.postMessage(JSON.stringify(event.data))})</script>`;
}

function PagePreview(props: {
  preview: Extract<OfficePreview, { kind: "page" }>;
  name: string;
  path: string;
  sizeBytes: number | null;
  openExternalUrl?: OfficeArtifactProps["openExternalUrl"];
  quoteComment?: OfficeArtifactProps["quoteComment"];
  testID?: string;
}) {
  const source = computed(() => officePreviewDocument(props.preview.html, props.name));
  type Selection = { quote: string; x: number; y: number };
  const selection = signal<Selection | null>(null);
  const selections = (): Selection[] => {
    const current = selection();
    return current ? [current] : [];
  };
  const failed = signal(false);
  let dirty = false;
  let frame: ViewRef | undefined;
  let selectionRevision = 0;
  const readMessage = async (data: string) => {
    const parsed = messageSchema.safeParse(JSON.parse(data));
    if (!parsed.success) return;
    const message = parsed.data;
    if (message.type === linkMessage) {
      const url = message.url.trim();
      if (/^(?:https?:\/\/|mailto:)/i.test(url)) props.openExternalUrl?.(url);
      return;
    }
    if (dirty) return;
    const revision = ++selectionRevision;
    if (!message.text) {
      selection.set(null);
      return;
    }
    const bounds = await frame?.measure();
    if (!bounds || dirty || revision !== selectionRevision) return;
    const quote = message.place ? `${message.place}:\n${message.text}` : message.text;
    selection.set({
      quote,
      x: bounds.pagePosition.x + Math.max(0, Math.min(message.x, bounds.bounds.size.width)),
      y: bounds.pagePosition.y + Math.max(0, Math.min(message.y, bounds.bounds.size.height)) - 10,
    });
  };
  const slides = () => {
    const count = props.preview.slideCount;
    return count === null ? "" : t(count === 1 ? "filesView.artifact.office.slidesSingle" : "filesView.artifact.office.slidesPlural", { slides: count });
  };
  return (
    <View testID={props.testID} class="h-full min-h-0 flex-col">
      <ArtifactMetaBar items={[slides(), formatArtifactSize(props.sizeBytes)]} />
      <View ref={(ref) => { frame = ref; }} class="min-h-0 flex-1 bg-surface-background">
        {failed() ? <ContentState title={t("filesView.artifact.office.unreadable")} /> : (
          <WebView
            testID={part(props.testID, "frame")}
            html={source()}
            incognito
            allowNavigation={[]}
            accessibilityLabel={props.name}
            class="size-full"
            onError={() => failed.set(true)}
            onMessage={({ data }) => void readMessage(data).catch(() => undefined)}
          />
        )}
      </View>
      <Each of={selections()} key={(item) => item.quote}>
        {(item) => (
          <QuoteCommentMenu
            {...props.quoteComment}
            anchor={item()}
            quote={item().quote}
            fileLabel={props.path}
            onClose={() => {
              dirty = false;
              selectionRevision++;
              selection.set(null);
            }}
            onDirtyChange={(value: boolean) => { dirty = value; }}
            testID={part(props.testID, "comment")}
          />
        )}
      </Each>
    </View>
  );
}

function WorkbookView(props: WorkbookInputs & {
  book: OfficeWorkbook;
  bytes: Bytes;
  path: string;
  sizeBytes: number | null;
  readBytes: () => Promise<Bytes>;
  onSave?: (bytes: Bytes) => Promise<boolean>;
  onChangedOnDisk: () => void;
  queue: { current: Promise<void> };
  testID?: string;
}) {
  const sheets = props.book.opened.sheets;
  const selected = signal(0);
  const sheet = () => sheets[selected()];
  const view = signal<SheetView | null>(null);
  const revision = signal(0);
  const layoutFailed = signal(false);
  const unsupported = signal(props.book.opened.unsupported);
  const saveStatus = signal<SaveStatus>("idle");
  const changed = signal(new Set(props.book.opened.unseen));
  const undo: HistoryEdit[] = [];
  const redo: HistoryEdit[] = [];
  let onDisk = props.bytes;
  let latest = props.bytes;
  const editable = () => Boolean(props.onSave) && sheet()?.protected === false;
  const reload = () => revision.set(revision() + 1);
  effect(() => {
    revision();
    const index = selected();
    let active = true;
    layoutFailed.set(false);
    void props.book.layout(index, editable()).then((next) => {
      if (active) view.set(next);
    }, () => {
      if (active) layoutFailed.set(true);
    });
    return () => { active = false; };
  });
  const persist = async (next: Bytes) => {
    const save = props.onSave;
    if (!save) return;
    saveStatus.set("saving");
    try {
      const found = await props.readBytes();
      if (found.length !== onDisk.length || !found.every((byte, at) => byte === onDisk[at])) {
        toast.error(t("filesView.artifact.office.changedOnDisk"));
        props.onChangedOnDisk();
        return;
      }
      if (!await save(next)) throw new Error("write failed");
      onDisk = next;
      saveStatus.set("saved");
    } catch {
      saveStatus.set("failed");
    }
  };
  const enqueue = (task: () => Promise<void>) => {
    props.queue.current = props.queue.current.then(task).catch(() => {
      saveStatus.set("failed");
      reload();
    });
  };
  const apply = async ({ bytes, unsupported: count, patches }: BookChange) => {
    latest = bytes;
    unsupported.set(count);
    const current = view();
    const updated = current && patches ? props.patchSheetView?.(current, patches) : null;
    if (updated) view.set(updated);
    else reload();
    await persist(bytes);
  };
  const finish = async (edit: BookEdit, record: (previous: CellRestore[]) => void) => {
    if (edit.status === "invalid-formula") toast.error(t("filesView.artifact.office.invalidFormula"));
    if (edit.status === "changed") {
      record(edit.previous);
      await apply(edit);
    } else reload();
  };
  const step = (from: HistoryEdit[], to: HistoryEdit[]) => enqueue(async () => {
    const edit = from.at(-1);
    if (!edit) return;
    selected.set(edit.sheet);
    if ("bytes" in edit) {
      const { previousBytes, ...change } = await props.book.restoreBytes(edit.bytes);
      from.pop();
      to.push({ sheet: edit.sheet, bytes: previousBytes });
      await apply(change);
    } else {
      await finish(await props.book.restore(edit.sheet, edit.cells), (cells) => {
        from.pop();
        to.push({ sheet: edit.sheet, cells });
      });
    }
  });
  const restructure = (change: StructureChange) => enqueue(async () => {
    const { previousBytes, ...next } = await props.book.restructure(change);
    redo.length = 0;
    undo.push({ sheet: change.sheet, bytes: previousBytes });
    if (undo.length > 100) undo.shift();
    await apply(next);
  });

  const body = (initial: SheetView, name: string) => {
    const index = initial.sheet;
    const current = () => {
      const next = view();
      return next?.sheet === index ? next : initial;
    };
    const rowNumber = (row: number) => {
      const rows = current().rowNumbers;
      return rows[row] ?? (rows.at(-1) ?? 0) + row - rows.length + 1;
    };
    const noteAt = (row: number, column: number) => current().notes.get(cellKey(rowNumber(row), column));
    const locked = (row: number, column: number) => sheet()?.protected === true || current().lockedCells.has(cellKey(rowNumber(row), column));
    const editing = (): TableEditing | undefined => editable() ? {
      canEdit: (row: number, column: number) => row >= 0 && !locked(row, column),
      inputOf: (row: number, column: number) => noteAt(row, column)?.input ?? current().rows[row]?.[column] ?? "",
      commit: (cells: CellInput[]) => {
        const input = cells.map(({ row, column, input }) => ({ row: rowNumber(row), column, input }));
        const before = current();
        const optimistic = props.patchSheetView?.(before, input.map(({ row, column, input }) => ({ sheet: index, row, column, display: input, note: before.notes.get(cellKey(row, column)) ?? null })), true);
        if (optimistic) view.set(optimistic);
        enqueue(async () => {
          await finish(await props.book.edit(index, input), (previous) => {
            redo.length = 0;
            undo.push({ sheet: index, cells: previous });
            if (undo.length > 100) undo.shift();
          });
        });
      },
      undo: () => step(undo, redo),
      redo: () => step(redo, undo),
      structure: current().canRestructure ? {
        insertRow: (row: number) => restructure({ sheet: index, axis: "row", at: rowNumber(row), delta: 1 }),
        deleteRow: (row: number) => restructure({ sheet: index, axis: "row", at: rowNumber(row), delta: -1 }),
        insertColumn: (column: number) => restructure({ sheet: index, axis: "column", at: column, delta: 1 }),
        deleteColumn: (column: number) => restructure({ sheet: index, axis: "column", at: column, delta: -1 }),
      } : undefined,
    } : undefined;
    const marked = computed(() => {
      const shown = new Set<string>();
      const marks = changed();
      const data = current();
      if (marks.size === 0) return shown;
      data.rowNumbers.forEach((row, at) => {
        for (let column = 0; column < data.columnCount; column++) {
          if (marks.has(`${index}:${cellKey(row, column)}`)) shown.add(`${at}:${column}`);
        }
      });
      return shown;
    });
    const statusText = () => {
      const status = saveStatus();
      const count = unsupported();
      const pending = count === 0 ? "" : t(count === 1 ? "filesView.artifact.office.externalResultsSingle" : "filesView.artifact.office.externalResultsPlural", { count });
      return [status === "idle" ? "" : t(`filesView.artifact.office.${status}`), pending].filter(Boolean).join(" · ");
    };
    return (
      <TableGrid
        {...props.table}
        testID={part(props.testID, "table")}
        tableId={`${props.path}#${name}`}
        header={current().header}
        rows={current().rows}
        rowLabels={current().rowNumbers}
        columnCount={current().columnCount}
        dataColumnCount={current().dataColumnCount}
        totalRows={current().totalRows}
        sizeBytes={props.sizeBytes}
        pinnedRows={current().headingRow ? 1 : 0}
        hrefOf={(row: number, column: number) => {
          const note = noteAt(row, column);
          return note?.href ?? note?.formula?.match(/^HYPERLINK\(\s*"([^"]+)"/i)?.[1];
        }}
        editing={editing()}
        changedCells={marked()}
        onSeen={(keys: string[]) => void props.book.seen(keys.map((key) => {
          const [row = -1, column = -1] = key.split(":").map(Number);
          return `${index}:${cellKey(rowNumber(row), column)}`;
        })).then((unseen) => changed.set(new Set(unseen)), () => undefined)}
        commentTarget={{ fileLabel: props.path, place: sheets.length > 1 ? `Sheet "${name}"` : undefined }}
        describeCell={(row: number, column: number) => {
          const reference = `${current().header[column]}${rowNumber(row)}`;
          if (locked(row, column)) return `${reference} ${t("filesView.artifact.office.locked")}`;
          const formula = noteAt(row, column)?.formula;
          return formula ? `${reference} =${formula}` : reference;
        }}
        openExternalUrl={props.openExternalUrl}
        status={statusText()}
        statusHint={unsupported() === 0 ? undefined : t("filesView.artifact.office.externalResultsHint")}
        actions={
          <>
            {saveStatus() === "failed" ? (
              <Tooltip content={<Text>{t("contextTooltips.files.retrySave")}</Text>}>
                <Button testID={part(props.testID, "retry-save")} variant="outline" size="sm" label={t("filesView.artifact.state.retry")} onPress={() => enqueue(() => persist(latest))} />
              </Tooltip>
            ) : null}
            {sheets.length > 1 ? (
              <Select
                testID={part(props.testID, "sheet")}
                label={t("filesView.artifact.office.sheet")}
                options={sheets.map((entry, at) => ({ value: String(at), title: entry.name }))}
                value={String(index)}
                triggerClass="max-w-48"
                fitContent
                onValueChange={(next) => selected.set(Number(next))}
              />
            ) : null}
          </>
        }
      />
    );
  };
  const failed = computed(() => layoutFailed() || !sheet());
  const readySheet = computed(() => !failed() && view()?.sheet === selected() ? selected() : null);
  return () => {
    if (failed()) {
      return (
        <ContentState
          title={t("filesView.artifact.office.unreadable")}
          actions={<Button testID={part(props.testID, "retry-layout")} variant="outline" size="sm" label={t("filesView.artifact.state.retry")} onPress={props.onChangedOnDisk} />}
        />
      );
    }
    if (readySheet() === null) return <ContentLoadingState label={t("filesView.artifact.state.loading")} />;
    return <Each of={[readySheet()]} key={(index) => index}>
      {(index) => {
        const sheetIndex = index();
        const current = untracked(view);
        const chosen = sheetIndex === null ? undefined : sheets[sheetIndex];
        return current && chosen ? body(current, chosen.name) : null;
      }}
    </Each>;
  };
}

export function OfficeArtifact(props: OfficeArtifactProps) {
  const attempt = signal(0);
  const state = signal<LoadState>({ status: "loading" });
  const id = (suffix: string) => part(props.testID, suffix);
  effect(() => {
    const revision = attempt();
    const { name, path, loadBytes, readPreview = readOfficePreviewLocal } = props;
    const controller = new AbortController();
    const { signal } = controller;
    const queue = { current: Promise.resolve() };
    let book: OfficeWorkbook | undefined;
    state.set({ status: "loading" });
    void (async () => {
      let bytes: Bytes;
      try {
        bytes = await loadBytes(path, signal);
      } catch {
        if (!signal.aborted) state.set({ status: "read-failed" });
        return;
      }
      if (signal.aborted) return;
      try {
        const preview = await readPreview(name, path, bytes);
        if (preview?.kind === "workbook") book = preview.book;
        if (signal.aborted) book?.close();
        else if (revision === attempt()) state.set(preview ? { status: "ready", preview, queue } : { status: "unreadable" });
      } catch {
        if (!signal.aborted) state.set({ status: "unreadable" });
      }
    })();
    return () => {
      controller.abort();
      if (book) void queue.current.finally(() => book?.close());
    };
  });
  const retry = () => attempt.set(attempt() + 1);
  return () => {
    const current = state();
    if (current.status === "loading") return <ContentLoadingState testID={id("loading")} label={t("filesView.artifact.state.loading")} />;
    if (current.status === "read-failed") return (
      <ContentState
        testID={id("read-failed")}
        icon={<Icon name="error-warning" class="size-10 text-status-error" />}
        title={t("filesView.artifact.state.readFailed", { name: props.name })}
        actions={
          <Tooltip content={<Text>{t("contextTooltips.files.retryFile")}</Text>}>
            <Button testID={id("retry")} variant="outline" size="sm" onPress={retry} accessibilityLabel={t("filesView.artifact.state.retry")}>
              <Icon name="refresh" class="me-2 size-4" />
              <Text>{t("filesView.artifact.state.retry")}</Text>
            </Button>
          </Tooltip>
        }
      />
    );
    if (current.status === "unreadable") return (
      <BinaryArtifact name={props.name} path={props.path} sizeBytes={props.sizeBytes} download={props.actions} description={t("filesView.artifact.office.unreadable")} />
    );
    if (current.status !== "ready") return null;
    const { preview, queue } = current;
    if (preview.kind === "page") return (
      <PagePreview
        preview={preview}
        name={props.name}
        path={props.path}
        sizeBytes={props.sizeBytes}
        openExternalUrl={props.openExternalUrl}
        quoteComment={props.quoteComment}
        testID={id("page")}
      />
    );
    const { path, loadBytes, onSave } = props;
    return (
      <WorkbookView
        book={preview.book}
        bytes={preview.bytes}
        path={path}
        sizeBytes={props.sizeBytes}
        readBytes={async () => {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 60_000);
          try {
            return await loadBytes(path, controller.signal);
          } finally {
            clearTimeout(timer);
          }
        }}
        onSave={onSave ? (bytes) => onSave(path, bytes) : undefined}
        onChangedOnDisk={() => {
          const active = state();
          if (active.status === "ready" && active.queue === queue) retry();
        }}
        queue={queue}
        patchSheetView={props.patchSheetView}
        openExternalUrl={props.openExternalUrl}
        table={props.table}
        testID={id("workbook")}
      />
    );
  };
}
