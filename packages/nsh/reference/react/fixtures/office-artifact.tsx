import { useCallback, useLayoutEffect, useRef, useState } from "react";

import { OfficeArtifact } from "@/components/views/files/previews/OfficeArtifact";
import { WorkbookBook } from "@/components/views/files/previews/documentClient";
import { adoptWorkbook, handleDocumentCall } from "@/components/views/files/previews/documentHost";
import type { OfficePreview } from "@/components/views/files/previews/officeDocument";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import { freshBytes, officeArtifactStates, pageHtml, workbookDocument, type OfficeArtifactState } from "../../../src/ui/office-artifact.states";
import { Tagger } from "./tag";

function Frame({ state }: { state: OfficeArtifactState }) {
  const reads = useRef(0);
  const bytes = useRef(freshBytes());
  const loadBytes = useCallback(async () => {
    reads.current++;
    if (state.branch === "loading") return new Promise<Uint8Array<ArrayBuffer>>(() => undefined);
    if (state.branch === "read-failed" || (state.branch === "retry" && reads.current === 1)) throw new Error("Read failed");
    return bytes.current;
  }, [state.branch]);
  const readPreview = useCallback(async (): Promise<OfficePreview | null> => {
    if (state.branch === "unreadable") return null;
    if (state.branch === "parse-error") throw new Error("Not a document");
    if (state.branch.startsWith("book")) {
      const initial = bytes.current;
      const opened = await adoptWorkbook(state.id, state.path, state.name, initial, workbookDocument(state));
      if (!opened) throw new Error("Invalid fixture workbook");
      const book = new WorkbookBook((op, args, onChunk) => handleDocumentCall(op, args, (chunk) => onChunk?.(chunk)), state.id, opened);
      if (state.branch === "book-layout-loading") book.layout = () => new Promise(() => undefined);
      if (state.branch === "book-layout-error") book.layout = async () => { throw new Error("Sheet unavailable"); };
      return { kind: "workbook", book, bytes: initial };
    }
    return { kind: "page", html: pageHtml, slideCount: state.slides ?? null };
  }, [state]);
  return (
    <div data-testid={state.id} dir={state.direction} style={{ width: state.width, height: state.height }}>
      <OfficeArtifact
        name={state.name}
        path={state.path}
        sizeBytes={state.sizeBytes}
        loadBytes={loadBytes}
        actions={<button data-testid={`${state.id}-download`}>Save file</button>}
        readPreview={readPreview}
        onSave={state.canSave ? async (_path, next) => { bytes.current = next; return true; } : undefined}
      />
    </div>
  );
}

function tag(root: HTMLElement) {
  for (const state of officeArtifactStates) {
    const frame = root.querySelector(`[data-testid="${state.id}"]`);
    const page = frame?.querySelector("iframe");
    page?.setAttribute("data-testid", `${state.id}-page-frame`);
    if (page) frame?.firstElementChild?.setAttribute("data-testid", `${state.id}-page`);
    if (state.branch === "loading") frame?.querySelector('[role="status"]')?.setAttribute("data-testid", `${state.id}-loading`);
    if (state.branch === "read-failed" || (state.branch === "retry" && !page)) frame?.querySelector("button")?.setAttribute("data-testid", `${state.id}-retry`);
    if (state.branch === "book-layout-error") frame?.querySelector("button")?.setAttribute("data-testid", `${state.id}-workbook-retry-layout`);
    frame?.querySelector('[role="combobox"]')?.setAttribute("data-testid", `${state.id}-workbook-sheet`);
  }
}

export function OfficeArtifactFixture() {
  const translated = new URLSearchParams(location.search).get("locale") === "ar";
  const [ready, setReady] = useState(!translated);
  useLayoutEffect(() => {
    if (translated) void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
  }, [translated]);
  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready && officeArtifactStates.map((state) => <Frame key={state.id} state={state} />)}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
