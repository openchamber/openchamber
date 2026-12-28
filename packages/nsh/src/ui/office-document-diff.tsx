import { computed, effect, keymap, resource, Scroll, signal, Text, View } from "nsh";
import type { JSX, ScrollRef } from "nsh";

import { DOCUMENT_DATA_URL } from "@/components/views/files/documentVersions";
import type { SheetDifference } from "@/components/views/files/previews/workbook/workbookDiff";
import { getFileExtension } from "@/lib/toolHelpers";
import { extractDocumentAttachments } from "@/sync/document-attachments";

import { t } from "../lib/i18n";
import { ContentLoadingState, ContentState } from "./content-state";
import { Icon } from "./icon";

type DocumentText = { original: string; modified: string };

export type OfficeDocumentComparison =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "sheets"; sheets: SheetDifference[] }
  | ({ kind: "text" } & DocumentText);

export type OfficeDocumentDiffProps = {
  filePath: string;
  original: string;
  modified: string;
  renderText: (text: DocumentText) => JSX.Element;
  comparison?: OfficeDocumentComparison;
  testID?: string;
};

const MAX_SHOWN_CELLS = 2_000;
const CELL_INSET = 16;
const MONOSPACE_ADVANCE = 12.5 * 0.602;
const META = "text-[12.5px] leading-[18px]";
const COLUMNS = ["cell", "before", "after"] as const;
const BODY_COLORS = ["text-muted-foreground", "bg-status-error/10 text-foreground", "bg-status-success/10 text-foreground"];
const LOADING = { kind: "loading" } as const;
const FAILED = { kind: "failed" } as const;
const EMPTY_WORKBOOK = { kind: "sheets", sheets: [] } satisfies OfficeDocumentComparison;

const bytesOf = (dataUrl: string) => dataUrl
  ? Uint8Array.from(atob(dataUrl.replace(DOCUMENT_DATA_URL, "")), (character) => character.charCodeAt(0))
  : null;

async function documentText(name: string, bytes: Uint8Array<ArrayBuffer> | null) {
  if (!bytes) return "";
  const extracted = await extractDocumentAttachments(new File([bytes], name));
  return (await extracted?.textFile.text()) ?? "";
}

async function compare(filePath: string, original: string, modified: string): Promise<OfficeDocumentComparison> {
  const before = bytesOf(original);
  const after = bytesOf(modified);
  const extension = getFileExtension(filePath);
  if (extension === "xlsx" || extension === "ods") return before || after ? FAILED : EMPTY_WORKBOOK;
  const name = filePath.split(/[/\\]/).pop() ?? filePath;
  const [left, right] = await Promise.all([documentText(name, before), documentText(name, after)]);
  return { kind: "text", original: left, modified: right };
}

const collapsedWhitespace = (value: string) => value.replace(/[\t\n\f\r ]+/g, " ").replace(/^ | $/g, "");

function columnWidth(text: string) {
  let units = 0;
  for (const character of text) {
    if (/\p{Mark}/u.test(character)) continue;
    units += /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Extended_Pictographic}]/u.test(character) ? 2 : 1;
  }
  return Math.ceil((CELL_INSET + units * MONOSPACE_ADVANCE) * 2) / 2;
}

function sheetColumns(labels: readonly string[], rows: readonly (readonly string[])[], available: number) {
  const minimum = labels.map((label) => Math.max(...label.split(" ").map(columnWidth)));
  const preferred = labels.map(columnWidth);
  for (const row of rows) {
    row.forEach((value, index) => {
      preferred[index] = Math.max(preferred[index], columnWidth(value));
      for (const word of value.split(" ")) minimum[index] = Math.max(minimum[index], columnWidth(word));
    });
  }

  const reference = Math.max(Math.min(64, available - minimum[1] - minimum[2]), minimum[0]);
  const afterReference = Math.max(available - reference, minimum[1] + minimum[2]);
  const preferredPair = preferred[1] + preferred[2];
  if (afterReference >= preferredPair) {
    const before = Math.round(afterReference * preferred[1] / preferredPair);
    return [reference, before, afterReference - before];
  }
  const pairMinimum = minimum[1] + minimum[2];
  const before = minimum[1] + Math.floor((afterReference - pairMinimum) * (preferred[1] - minimum[1]) / (preferredPair - pairMinimum));
  return [reference, before, afterReference - before];
}

type SheetChangesProps = { sheet: SheetDifference; showName: boolean; testID?: string };

function SheetChanges(props: SheetChangesProps) {
  const viewport = signal(0);
  let offset = 0;
  let scroll: ScrollRef | undefined;
  const part = (name: string) => props.testID ? `${props.testID}-${name}` : undefined;
  const labels = computed(() => [t("diffView.document.cell"), t("diffView.document.before"), t("diffView.document.after")]);
  const cells = computed(() => props.sheet.cells.slice(0, MAX_SHOWN_CELLS));
  const values = computed(() => cells().map((cell) => [cell.reference, collapsedWhitespace(cell.before), collapsedWhitespace(cell.after)]));
  const widths = computed(() => sheetColumns(labels(), values(), viewport()));
  const tableWidth = () => widths().reduce((sum, width) => sum + width, 0);
  const overflows = () => viewport() > 0 && tableWidth() > viewport() + 1;
  const renderRow = (row: readonly string[], header: boolean, id: string | undefined) => (
    <View testID={id} role="row" class="flex-row items-stretch">
      {row.map((value, index) => (
        <View
          testID={id ? `${id}-${COLUMNS[index]}` : undefined}
          role={header ? "columnheader" : "cell"}
          accessibilityLabel={value || undefined}
          class={`shrink-0 justify-center border-b border-oc-edge-muted px-2 py-1 ${header ? "font-medium text-muted-foreground" : BODY_COLORS[index]}`}
          style={{ width: widths()[index] }}
        >
          <Text class="min-h-[1.125rem] text-start">{value}</Text>
        </View>
      ))}
    </View>
  );

  const focused = signal(false);
  const pan = (step: number) => {
    offset = Math.max(0, Math.min(tableWidth() - viewport(), offset + step));
    scroll?.scrollTo({ x: offset, animated: false });
  };
  effect(() => {
    if (!focused() || !overflows()) return;
    const options = { when: "always", overFocused: true, repeat: true } as const;
    const unbind = [keymap.bind("left", () => pan(-40), options), keymap.bind("right", () => pan(40), options)];
    return () => unbind.forEach((stop) => stop());
  });

  return (
    <View testID={props.testID} class="min-w-0 flex-col gap-1">
      {() => props.showName
        ? <Text testID={part("name")} role="header" accessibilityLevel={3} class="text-start text-[13.5px] leading-[20px] text-foreground">{props.sheet.name}</Text>
        : null}
      {() => props.sheet.status !== "changed"
        ? <Text testID={part("status")} class={`${META} text-start text-muted-foreground`}>
          {t(props.sheet.status === "added" ? "diffView.document.sheetAdded" : "diffView.document.sheetRemoved")}
        </Text>
        : null}
      <Scroll
        ref={(ref) => { scroll = ref; }}
        testID={part("scroll")}
        horizontal
        focusable={overflows()}
        onFocus={() => focused.set(true)}
        onBlur={() => focused.set(false)}
        onScroll={({ offset: position }) => { offset = position.x; }}
        onLayout={({ bounds }) => viewport.set(bounds.size.width)}
        class="w-full"
      >
        <View testID={part("table")} role="table" selectable class={`shrink-0 font-mono ${META}`} style={{ width: tableWidth() }}>
          <View role="rowgroup">
            {() => renderRow(labels(), true, part("header"))}
          </View>
          <View role="rowgroup">
            {() => values().map((row, index) => renderRow(row, false, part(`row-${cells()[index].reference}`)))}
          </View>
        </View>
      </Scroll>
      {() => props.sheet.cells.length > cells().length
        ? <Text testID={part("truncated")} class={`${META} text-start text-muted-foreground`}>
          {t("diffView.document.truncated", { shown: cells().length, total: props.sheet.cells.length })}
        </Text>
        : null}
    </View>
  );
}

export function OfficeDocumentDiff(props: OfficeDocumentDiffProps) {
  const request = computed(() => [props.filePath, props.original, props.modified] as const);
  const loaded = resource(
    () => props.comparison ? undefined : request(),
    ([path, original, modified]) => compare(path, original, modified).catch(() => FAILED),
  );
  const result = () => props.comparison ?? (loaded.loading() ? LOADING : loaded() ?? LOADING);
  const unchanged = () => <ContentState testID={props.testID} title={t("diffView.document.noContentChange")} />;

  return () => {
    const current = result();
    switch (current.kind) {
      case "loading":
        return <ContentLoadingState testID={props.testID} label={t("diffView.state.loadingDiff")} />;
      case "failed":
        return <ContentState
          testID={props.testID}
          icon={<View testID={props.testID ? `${props.testID}-icon` : undefined} accessibilityElementsHidden>
            <Icon name="error-warning" class="size-8 text-status-error" />
          </View>}
          title={t("diffView.document.failed")}
        />;
      case "text":
        return current.original === current.modified ? unchanged() : props.renderText(current);
      case "sheets":
        if (current.sheets.length === 0) return unchanged();
        return (
          <View testID={props.testID} class="w-full flex-col gap-4 p-3">
            {current.sheets.map((sheet, index) => (
              <SheetChanges
                testID={props.testID ? `${props.testID}-sheet-${index}` : undefined}
                sheet={sheet}
                showName={current.sheets.length > 1 || sheet.status !== "changed"}
              />
            ))}
          </View>
        );
    }
  };
}
