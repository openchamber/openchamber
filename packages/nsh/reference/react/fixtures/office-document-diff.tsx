import React from "react";

import { OfficeDocumentDiff } from "@/components/views/files/OfficeDocumentDiff";
import { escapeXml, packArchive } from "@/components/views/files/previews/workbook/rezip";
import { I18nProvider } from "@/lib/i18n";
import { dict as spanish } from "@/lib/i18n/messages/es";
import { useI18nStore } from "@/lib/i18n/store";

import {
  loadingDocumentName,
  officeDocumentDiffFixtureLocale,
  officeDocumentDiffStates,
  officeDocumentDiffTruncatedState,
} from "../../../src/ui/office-document-diff.states";
import type { OfficeDocumentDiffState, WorkbookSheetFixture } from "../../../src/ui/office-document-diff.states";

function sheetXml({ name, cells }: WorkbookSheetFixture) {
  const rows = new Map<number, string[]>();
  for (const [row, column, value] of cells) {
    const data = rows.get(row) ?? [];
    data[column] = `<table:table-cell office:value-type="string"><text:p>${escapeXml(value)}</text:p></table:table-cell>`;
    rows.set(row, data);
  }
  let nextRow = 1;
  const elements: string[] = [];
  for (const [row, data] of rows) {
    const skipped = row - nextRow;
    if (skipped > 0) elements.push(`<table:table-row table:number-rows-repeated="${skipped}"><table:table-cell/></table:table-row>`);
    const values = Array.from(data, (cell) => cell ?? "<table:table-cell/>").join("");
    elements.push(`<table:table-row>${values}</table:table-row>`);
    nextRow = row + 1;
  }
  return `<table:table table:name="${escapeXml(name)}">${elements.join("")}</table:table>`;
}

async function ods(sheets: readonly WorkbookSheetFixture[]) {
  const xml = `<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:spreadsheet>${sheets.map(sheetXml).join("")}</office:spreadsheet></office:body></office:document-content>`;
  const bytes = await packArchive({ "content.xml": new TextEncoder().encode(xml) });
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return `data:application/vnd.oasis.opendocument.spreadsheet;base64,${btoa(binary)}`;
}

async function inputs({ preview }: OfficeDocumentDiffState) {
  switch (preview.kind) {
    case "loading":
      return { filePath: loadingDocumentName, original: preview.original, modified: "" };
    case "failed":
      return { filePath: "damaged.docx", original: "!", modified: "" };
    case "empty-workbook":
      return { filePath: "budget.ods", original: "", modified: "" };
    case "document":
      return { filePath: "plan.docx", original: preview.original, modified: preview.modified };
    case "workbook": {
      const [original, modified] = await Promise.all([ods(preview.before), ods(preview.after)]);
      return { filePath: "budget.ods", original, modified };
    }
  }
}

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagSheets(root: Element, id: string) {
  Array.from(root.querySelectorAll("section")).forEach((section, index) => {
    const sheet = `${id}-sheet-${index}`;
    tag(section, sheet);
    tag(section.querySelector("h3"), `${sheet}-name`);
    tag(section.querySelector("p.text-muted-foreground:first-child, h3 + p"), `${sheet}-status`);
    tag(section.querySelector("div.overflow-x-auto + p"), `${sheet}-truncated`);
    const table = section.querySelector("table");
    tag(table, `${sheet}-table`);
    const scroll = table?.parentElement;
    tag(scroll, `${sheet}-scroll`);
    Array.from(table?.rows ?? []).forEach((row) => {
      const rowId = row.parentElement?.tagName === "THEAD" ? `${sheet}-header` : `${sheet}-row-${row.cells[0].textContent}`;
      tag(row, rowId);
      tag(row.cells[0], `${rowId}-cell`);
      tag(row.cells[1], `${rowId}-before`);
      tag(row.cells[2], `${rowId}-after`);
    });
  });
}

function Frame({ state, versions }: { state: OfficeDocumentDiffState; versions: Awaited<ReturnType<typeof inputs>> }) {
  const { id, width, height, direction, preview } = state;
  const frame = React.useRef<HTMLDivElement>(null);
  const truncated = state === officeDocumentDiffTruncatedState;
  React.useLayoutEffect(() => {
    const node = frame.current;
    if (!node) return;
    const tagContent = () => {
      const child = node.firstElementChild;
      if (!child) return;
      const loading = child.matches("[role=status]");
      if (preview.kind === "loading") {
        const label = child.querySelector("span");
        if (!loading || !label) return;
        tag(label, `${id}-label`);
        tag(child.querySelector("[data-spinner]"), `${id}-spinner`);
      } else {
        if (loading) return;
        if (preview.kind === "workbook") {
          tagSheets(child, id);
          if (truncated) node.scrollTop = node.scrollHeight;
        } else if (child.hasAttribute("data-render-text")) {
          tag(child.querySelector("[data-original]"), `${id}-original`);
          tag(child.querySelector("[data-modified]"), `${id}-modified`);
        } else {
          tag(child.querySelector(".typography-ui-header"), `${id}-title`);
          tag(child.querySelector("svg"), `${id}-icon`);
        }
      }
      tag(node, `${id}-frame`);
      tag(child, id);
    };
    const observer = new MutationObserver(tagContent);
    observer.observe(node, { childList: true, subtree: true });
    tagContent();
    return () => observer.disconnect();
  }, [id, preview, truncated]);

  const textStyle = { whiteSpace: "pre-wrap", fontSize: 13.5, lineHeight: "20px" } as const;
  return (
    <div ref={frame} dir={direction} style={{ width, height, overflow: truncated ? "hidden" : undefined }}>
      <OfficeDocumentDiff
        {...versions}
        renderText={({ original, modified }) => (
          <div data-render-text>
            {original ? <div data-original style={textStyle}>{original.trimEnd()}</div> : null}
            {modified ? <div data-modified style={textStyle}>{modified.trimEnd()}</div> : null}
          </div>
        )}
      />
    </div>
  );
}

export function OfficeDocumentDiffFixture() {
  const truncated = new URLSearchParams(location.search).get("unit") === officeDocumentDiffTruncatedState.id;
  const states = React.useMemo(() => truncated
    ? [officeDocumentDiffTruncatedState]
    : officeDocumentDiffStates.filter((state) => state !== officeDocumentDiffTruncatedState), [truncated]);
  const [versions, setVersions] = React.useState<Awaited<ReturnType<typeof inputs>>[]>();
  React.useLayoutEffect(() => {
    useI18nStore.setState({ locale: officeDocumentDiffFixtureLocale, dictionary: spanish });
    const read = File.prototype.arrayBuffer;
    const descriptor = Object.getOwnPropertyDescriptor(File.prototype, "arrayBuffer");
    Object.defineProperty(File.prototype, "arrayBuffer", {
      configurable: true,
      value(this: File) {
        return this.name === loadingDocumentName ? new Promise<ArrayBuffer>(() => undefined) : read.call(this);
      },
    });
    let active = true;
    void Promise.all(states.map(inputs)).then((values) => {
      if (active) setVersions(values);
    });
    return () => {
      active = false;
      if (descriptor) Object.defineProperty(File.prototype, "arrayBuffer", descriptor);
      else Reflect.deleteProperty(File.prototype, "arrayBuffer");
    };
  }, [states]);

  if (!versions) return null;
  return (
    <I18nProvider>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {Array.from({ length: Math.ceil(states.length / 4) }, (_, index) => (
          <div key={index} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
            {states.slice(index * 4, (index + 1) * 4).map((state, row) => (
              <Frame key={state.id} state={state} versions={versions[index * 4 + row]} />
            ))}
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
