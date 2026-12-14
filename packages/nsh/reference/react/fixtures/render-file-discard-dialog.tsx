import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { renderFileDiscardDialog } from "@/components/views/files/view/renderFileDiscardDialog";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { fileDiscardState, renderFileDiscardDialogStates } from "../../../src/ui/render-file-discard-dialog.states";
import type { FileDiscardDialogState } from "../../../src/ui/render-file-discard-dialog.states";
import { Tagger } from "./tag";

function DiscardDialogFrame({ state }: { state: FileDiscardDialogState }) {
  const { id, width, height, direction, locale, props } = state;
  const i18n = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = useState(props.confirmDiscardOpen ?? false);
  const [drafts, setDrafts] = useState(props.paths !== undefined);
  const retrySave = useRef(state.retrySave);
  const pending = { paths: props.paths ?? [], close: () => setDrafts(false) };
  useEffect(() => {
    if (useI18nStore.getState().locale !== locale) void useI18nStore.getState().setLocale(locale);
  }, [locale]);

  return (
    <div ref={setFrame} dir={direction} style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width, height }}>
      {frame && i18n.locale === locale ? (
        <OverlayContainerContext.Provider value={frame}>
          {(!props.confirmDiscardOpen && !props.paths) || (!canvas && !drafts) ? (
            <div className="p-4">
              <Button data-testid={`${id}-trigger`} onClick={() => setCanvas(true)}>{i18n.t("filesView.unsaved.title")}</Button>
            </div>
          ) : null}
          {renderFileDiscardDialog({
            closeState: { confirmDiscardOpen: canvas, setConfirmDiscardOpen: setCanvas },
            draft: { isSaving: props.isSaving ?? false },
            fileClosing: {
              askedDraftClose: drafts ? pending : null,
              savingDrafts: props.savingDrafts ?? false,
              discardAndContinue: () => setCanvas(false),
              discardDraftsAndClose: pending.close,
              saveAndContinue: async () => setCanvas(false),
              saveDraftsAndClose: async () => {
                if (retrySave.current) {
                  retrySave.current = false;
                  return;
                }
                pending.close();
              },
            },
            t: i18n.t,
          })}
          <Tagger apply={() => {
            const popup = frame.querySelector('[data-slot="dialog-content"]');
            popup?.setAttribute("data-testid", id);
            frame.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${id}-backdrop`);
            popup?.querySelector('[data-slot="dialog-header"]')?.setAttribute("data-testid", `${id}-header`);
            popup?.querySelector('[data-slot="dialog-title"]')?.setAttribute("data-testid", `${id}-title`);
            popup?.querySelector('[data-slot="dialog-description"]')?.setAttribute("data-testid", `${id}-description`);
            const footer = popup?.querySelector('[data-slot="dialog-footer"]');
            footer?.setAttribute("data-testid", `${id}-footer`);
            const [save, discard] = footer?.querySelectorAll("button") ?? [];
            save?.setAttribute("data-testid", `${id}-save`);
            discard?.setAttribute("data-testid", `${id}-discard`);
            const paths = popup?.querySelector("ul");
            paths?.setAttribute("data-testid", `${id}-paths`);
            paths?.querySelectorAll("li").forEach((row, index) => row.setAttribute("data-testid", `${id}-path-${index + 1}`));
          }} />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function FileDiscardDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = fileDiscardState(params.get("state") ?? (location.hash.slice(1) || params.get("unit") || ""));
  return <I18nProvider><DiscardDialogFrame state={state} /></I18nProvider>;
}

export const fileDiscardDialogStateFixtures = renderFileDiscardDialogStates.map(
  ({ id }) => [id, FileDiscardDialogFixture] as const,
);
