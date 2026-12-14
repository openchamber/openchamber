import { useLayoutEffect, useState } from "react";

import { SaveProjectPlanDialog } from "@/components/session/SaveProjectPlanDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { saveProjectPlanDialogState } from "../../../src/ui/save-project-plan-dialog.states";
import type { SaveProjectPlanDialogState } from "../../../src/ui/save-project-plan-dialog.states";

function tagDialog(frame: HTMLDivElement, id: string) {
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  if (!popup) return;

  const tag = (node: Element | null | undefined, part?: string) =>
    node?.setAttribute("data-testid", part ? `${id}-${part}` : id);
  tag(popup);
  tag(frame.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
  tag(popup.querySelector('[data-slot="dialog-header"]'), "header");
  tag(popup.querySelector('[data-slot="dialog-title"]'), "heading");
  tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
  const input = popup.querySelector('[data-slot="input"]');
  tag(input, "input");
  tag(input?.parentElement, "title-field");
  const preview = popup.querySelector(".overlay-scrollbar-container");
  tag(preview, "preview");
  tag(preview?.parentElement, "preview-frame");
  tag(preview?.parentElement?.parentElement, "preview-field");
  const footer = popup.querySelector('[data-slot="dialog-footer"]');
  const [cancel, save] = footer?.querySelectorAll("button") ?? [];
  tag(footer, "footer");
  tag(cancel, "cancel");
  tag(save, "save");

  const close = popup.querySelector('[data-slot="dialog-close"]');
  const closeName = close?.querySelector<HTMLElement>(".sr-only");
  if (close && closeName) {
    close.setAttribute("aria-label", closeName.textContent ?? "");
    closeName.hidden = true;
  }
}

function DialogFrame({ state }: { state: SaveProjectPlanDialogState }) {
  const { t } = useI18n();
  const { id, props, width, direction } = state;
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(props.open);
  const [saving, setSaving] = useState(props.saving ?? false);
  useLayoutEffect(() => {
    if (!frame) return;
    const mark = () => tagDialog(frame, id);
    const observer = new MutationObserver(mark);
    observer.observe(frame, { subtree: true, childList: true });
    mark();
    return () => observer.disconnect();
  }, [frame, id]);

  return (
    <div
      ref={setFrame}
      dir={direction}
      className="relative overflow-hidden bg-background text-foreground"
      style={{ width: `min(100vw, ${width}px)`, height: "100vh", transform: "translateZ(0)" }}
    >
      <div className="p-4">
        <Button data-testid={`${id}-trigger`} variant="outline" onClick={() => setOpen(true)}>
          {t("saveProjectPlanDialog.title")}
        </Button>
      </div>
      {frame ? (
        <OverlayContainerContext.Provider value={frame}>
          <SaveProjectPlanDialog {...props} open={open} saving={saving} onOpenChange={setOpen} onSave={() => setSaving(true)} />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function SaveProjectPlanDialogFixture() {
  const [state, setState] = useState(() => saveProjectPlanDialogState(
    location.hash.slice(1) || new URLSearchParams(location.search).get("state") || undefined,
  ));
  const locale = useI18nStore((current) => current.locale);
  useLayoutEffect(() => {
    const select = () => setState(saveProjectPlanDialogState(location.hash.slice(1)));
    window.addEventListener("hashchange", select);
    return () => window.removeEventListener("hashchange", select);
  }, []);
  useLayoutEffect(() => {
    void useI18nStore.getState().setLocale(state.locale);
  }, [state.locale]);
  return (
    <I18nProvider>
      {locale === state.locale ? <DialogFrame key={state.id} state={state} /> : null}
    </I18nProvider>
  );
}
