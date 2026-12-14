import { useLayoutEffect, useState } from "react";

import { BulkSessionDeleteConfirmDialog, FolderDeleteConfirmDialog, SessionDeleteConfirmDialog } from "@/components/session/sidebar/shell/ConfirmDialogs";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { confirmDialogsOpenerKey, confirmDialogsStates } from "../../../src/ui/confirm-dialogs.states";
import type { ConfirmDialogsState } from "../../../src/ui/confirm-dialogs.states";
import { Tagger } from "./tag";

function Confirmation({ state }: { state: ConfirmDialogsState }) {
  const [open, setOpen] = useState(state.initiallyOpen !== false);
  const [showDeletionDialog, setShowDeletionDialog] = useState(state.showDeletionDialog !== false);
  const { locale, t } = useI18n();
  const setValue = (next: ConfirmDialogsState["request"] | null) => setOpen(next !== null);
  const onConfirm = () => { if (!state.keepOpenOnConfirm) setOpen(false); };
  const preference = { showDeletionDialog, setShowDeletionDialog };
  let dialog;
  switch (state.kind) {
    case "session":
      dialog = <SessionDeleteConfirmDialog value={open ? state.request : null} setValue={setValue} onConfirm={onConfirm} {...preference} />;
      break;
    case "bulk":
      dialog = <BulkSessionDeleteConfirmDialog value={open ? state.request : null} setValue={setValue} onConfirm={onConfirm} {...preference} />;
      break;
    case "folder":
      dialog = <FolderDeleteConfirmDialog value={open ? state.request : null} setValue={setValue} onConfirm={onConfirm} />;
      break;
  }
  if (state.locale && locale !== state.locale) return null;
  return (
    <>
      <div className="flex items-start p-4">
        <button data-testid={`${state.id}-open`} type="button"
          className="inline-flex h-8 items-center rounded-md border border-border px-3 typography-ui-label"
          onClick={() => setOpen(true)}>{t(confirmDialogsOpenerKey)}</button>
      </div>
      {dialog}
    </>
  );
}

function ConfirmDialogsFrame({ state }: { state: ConfirmDialogsState }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    const previous = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.bottomSheet ? "mobile" : "desktop";
    if (state.locale) void useI18nStore.getState().setLocale(state.locale);
    return () => { window.__OPENCHAMBER_SURFACE__ = previous; };
  }, [state]);

  const tag = (root: HTMLElement) => {
    const popup = root.querySelector('[data-slot="dialog-content"]');
    if (!popup) return;
    popup.setAttribute("data-testid", state.id);
    const tagSlot = (slot: string) => {
      const node = root.querySelector(`[data-slot="dialog-${slot}"]`);
      node?.setAttribute("data-testid", `${state.id}-${slot}`);
      return node;
    };
    root.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${state.id}-backdrop`);
    tagSlot("header");
    tagSlot("title");
    tagSlot("description");
    const footer = tagSlot("footer");
    if (state.kind !== "folder") footer?.querySelector("div")?.setAttribute("data-testid", `${state.id}-actions`);
    const buttons = footer?.querySelectorAll("button");
    const parts = state.kind === "folder" ? ["cancel", "confirm"] : ["never-ask", "cancel", "confirm"];
    parts.forEach((part, index) => buttons?.[index]?.setAttribute("data-testid", `${state.id}-${part}`));
  };

  return (
    <div ref={setFrame} dir={state.direction ?? "ltr"} style={{ width: "100vw", height: "100vh" }}>
      {frame ? (
        <I18nProvider>
          <OverlayContainerContext.Provider value={frame}>
            <Confirmation state={state} />
            <Tagger apply={tag} />
          </OverlayContainerContext.Provider>
        </I18nProvider>
      ) : null}
    </div>
  );
}

export const confirmDialogsFixtures = confirmDialogsStates.map((state) => [
  state.id,
  () => <ConfirmDialogsFrame state={state} />,
] as const);
