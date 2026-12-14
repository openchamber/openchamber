import { useEffect, useState } from "react";

import { FileTreeCrudDialog } from "@/components/layout/sidebarFilesTree/FileTreeCrudDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { fileTreeCrudDialogState } from "../../../src/ui/file-tree-crud-dialog.states";
import type { FileTreeCrudDialogState } from "../../../src/ui/file-tree-crud-dialog.states";
import { Tagger } from "./tag";

export { fileTreeCrudDialogFixtureNames } from "../../../src/ui/file-tree-crud-dialog.states";

function tagDialog(root: HTMLElement, id: string) {
  const frame = root.querySelector(`[data-testid="${id}-frame"]`);
  const popup = frame?.querySelector('[data-slot="dialog-content"]');
  const [cancel, submit] = popup?.querySelectorAll('[data-slot="dialog-footer"] [data-slot="button"]') ?? [];
  frame?.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
  popup?.setAttribute("data-testid", id);
  popup?.querySelector('[data-slot="dialog-header"]')?.setAttribute("data-testid", `${id}-header`);
  popup?.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", `${id}-title`);
  popup?.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", `${id}-description`);
  popup?.querySelector('[data-slot="dialog-footer"]')?.setAttribute("data-testid", `${id}-footer`);
  popup?.querySelector('[data-slot="input"]')?.setAttribute("data-testid", `${id}-name`);
  cancel?.setAttribute("data-testid", `${id}-cancel`);
  submit?.setAttribute("data-testid", `${id}-submit`);
  submit?.querySelector("svg")?.setAttribute("data-testid", `${id}-spinner`);
}

function DialogCase({ state }: { state: FileTreeCrudDialogState }) {
  const { id, props } = state;
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [active, setActive] = useState(props.activeDialog);
  const [input, setInput] = useState(props.inputValue);
  const [submitting, setSubmitting] = useState(props.isSubmitting);
  const { locale, t } = useI18n();

  useEffect(() => {
    if (useI18nStore.getState().locale !== state.locale) {
      void useI18nStore.getState().setLocale(state.locale);
    }
  }, [state.locale]);

  return (
    <div ref={setFrame} data-testid={locale === state.locale ? `${id}-frame` : undefined} dir={state.direction} style={{ width: "100vw", height: "100vh" }}>
      {frame && locale === state.locale ? (
        <OverlayContainerContext.Provider value={frame}>
          <div className="flex flex-col items-start p-4">
            <Button data-testid={`${id}-open`} variant="outline" onClick={() => {
              setInput("");
              setSubmitting(false);
              setActive("createFile");
            }}>
              {t("sidebarFilesTree.dialog.createFile.title")}
            </Button>
          </div>
          <FileTreeCrudDialog
            activeDialog={active}
            dialogData={props.dialogData}
            inputValue={input}
            isSubmitting={submitting}
            onInputChange={setInput}
            onSubmit={() => {
              if ((active === "delete" || input.trim()) && !submitting) setSubmitting(true);
            }}
            onClose={() => setActive(null)}
          />
          <Tagger apply={(root) => tagDialog(root, id)} />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function FileTreeCrudDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = fileTreeCrudDialogState(params.get("state") ?? params.get("case") ?? (location.hash.slice(1) || params.get("unit")));
  return <I18nProvider><DialogCase state={state} /></I18nProvider>;
}
