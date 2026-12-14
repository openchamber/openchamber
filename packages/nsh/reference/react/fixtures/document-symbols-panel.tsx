import React from "react";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { javascript } from "@codemirror/lang-javascript";
import { markdown } from "@codemirror/lang-markdown";
import { python } from "@codemirror/lang-python";
import { go } from "@codemirror/lang-go";
import { rust } from "@codemirror/lang-rust";

import { DocumentSymbolsPanel } from "@/components/views/DocumentSymbolsPanel";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import {
  documentSymbolsPanelDocuments,
  documentSymbolsPanelRows,
  documentSymbolsPanelStates,
  type DocumentSymbolsPanelState,
} from "../../../src/ui/document-symbols-panel.states";
import { Tagger } from "./tag";

const LANGUAGES = { markdown, typescript: () => javascript({ typescript: true }), python, go, rust };

const tagPanel = (panel: HTMLElement, id: string) => {
  const tag = (element: Element | null, testID: string) => element?.setAttribute("data-testid", testID);
  const command = `${id}-command`;
  tag(panel.querySelector('[data-slot="command"]'), `${command}-root`);
  tag(panel.querySelector('[data-slot="command-input"]'), `${command}-input`);
  tag(panel.querySelector('[data-slot="command-empty"]'), `${command}-empty`);
  panel.querySelectorAll<HTMLElement>("[cmdk-item]").forEach((row) => {
    const from = (row.getAttribute("data-value") ?? "").split("\u0000")[1];
    if (!from) return;
    tag(row, `${command}-${from}`);
    tag(row.querySelector("svg"), `${command}-${from}-icon`);
    tag(row.querySelector(".truncate"), `${command}-${from}-name`);
    tag(row.querySelector(".tabular-nums"), `${command}-${from}-line`);
  });
};

const tagAll = (root: HTMLElement) => {
  for (const { id } of documentSymbolsPanelStates) {
    const panel = root.querySelector<HTMLElement>(`[data-testid="${id}-frame"] > [data-editor-overlay]`);
    if (panel) {
      panel.dataset.testid = id;
      tagPanel(panel, id);
    }
  }
};

function Frame({ id, width, height, direction, props, interactive }: DocumentSymbolsPanelState) {
  const { locale, t } = useI18n();
  const parent = React.useRef<HTMLDivElement>(null);
  const viewRef = React.useRef<EditorView | null>(null);
  const [ready, setReady] = React.useState(false);
  const [open, setOpen] = React.useState(props.open);
  React.useLayoutEffect(() => {
    const source = props.document && documentSymbolsPanelDocuments[props.document];
    const view = source ? new EditorView({
      parent: parent.current ?? undefined,
      state: EditorState.create({
        doc: source.text,
        extensions: source.language ? [LANGUAGES[source.language]()] : [],
      }),
    }) : null;
    viewRef.current = view;
    setReady(true);
    return () => view?.destroy();
  }, [props.document]);
  return (
    <div dir={direction ?? "ltr"} data-testid={`${id}-frame`} style={{ position: "relative", width, height }}>
      {interactive ? (
        <>
          <div ref={parent} style={{ position: "absolute", width: 1, height: 1, opacity: 0, overflow: "hidden" }} />
          <div className="typography-meta" style={{ position: "absolute", bottom: 0, insetInlineStart: 0, display: "flex", gap: 8 }}>
            <button type="button" data-testid={`${id}-toggle`} data-document-symbols-toggle="" onClick={() => setOpen(!open)}>
              {t("filesView.editor.symbols")}
            </button>
            <button type="button" data-testid={`${id}-outside`}>{t("filesView.editor.goToLine")}</button>
            <button type="button" data-testid={`${id}-french${locale === "fr" ? "-ready" : ""}`} data-document-symbols-toggle=""
              onClick={() => void useI18nStore.getState().applyProfileLocale("fr")}
            >
              {t("common.language.french")}
            </button>
          </div>
        </>
      ) : null}
      {ready && <DocumentSymbolsPanel open={open} onOpenChange={interactive ? setOpen : () => undefined} viewRef={viewRef} />}
    </div>
  );
}

export function DocumentSymbolsPanelFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {documentSymbolsPanelRows.map((row) => (
          <div key={row[0].id} style={{ display: "flex", gap: 12 }}>
            {row.map((state) => <Frame key={state.id} {...state} />)}
          </div>
        ))}
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}
