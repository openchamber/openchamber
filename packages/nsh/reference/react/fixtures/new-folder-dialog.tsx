import { useLayoutEffect, useState } from "react";

import { NewFolderDialog } from "@/components/session/sidebar/folders/NewFolderDialog";
import { closeNewFolderRequest, requestNewFolder, useNewFolderRequest } from "@/components/session/sidebar/folders/newFolderRequest";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { newFolderDialogId, newFolderDialogState, newFolderDialogStates } from "../../../src/ui/new-folder-dialog.states";
import { Tagger } from "./tag";

function NewFolderDialogFrame({ state }: { state: ReturnType<typeof newFolderDialogState> }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const { t, locale } = useI18n();
  const request = useNewFolderRequest((store) => store.request);
  const id = (part: string) => newFolderDialogId(state.id, part);
  const open = () => requestNewFolder({ projectLabel: state.projectLabel, create: () => {} });
  const tag = (root: HTMLElement) => {
    const popup = root.querySelector('[data-slot="dialog-content"]');
    popup?.setAttribute("data-testid", state.id);
    root.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", id("backdrop"));
    for (const [selector, part] of [
      ['[data-slot="dialog-header"]', "header"],
      ['[data-slot="dialog-title"]', "title"],
      ['[data-slot="dialog-description"]', "project"],
      ["form", "form"],
      ["input", "input"],
      ['[data-slot="dialog-footer"]', "footer"],
      ['[data-slot="dialog-footer"] > button:first-child', "cancel"],
      ['[data-slot="dialog-footer"] > button:last-child', "create"],
    ]) popup?.querySelector(selector)?.setAttribute("data-testid", id(part));
  };

  useLayoutEffect(() => {
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    window.__OPENCHAMBER_SURFACE__ = state.sheet ? "mobile" : "desktop";
    if (state.locale !== useI18nStore.getState().locale) void useI18nStore.getState().setLocale(state.locale);
    if (state.open) requestNewFolder({ projectLabel: state.projectLabel, create: () => {} });
    return () => {
      closeNewFolderRequest();
      window.__OPENCHAMBER_SURFACE__ = previousSurface;
    };
  }, [state]);

  return (
    <div
      ref={setFrame}
      dir={state.direction}
      data-testid={id("frame")}
      style={{ width: "100vw", height: "100vh", position: "relative", transform: "translateZ(0)", padding: 16 }}
    >
      {frame && locale === state.locale ? (
        <OverlayContainerContext.Provider value={frame}>
          <Button data-testid={id("open")} variant="outline" onClick={open}>{t("sessions.sidebar.folders.newFolderTitle")}</Button>
          {request === null ? <div data-testid={id("idle")} style={{ width: 1, height: 1 }} /> : null}
          <NewFolderDialog />
          <Tagger apply={tag} />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

function fixture(state: ReturnType<typeof newFolderDialogState>) {
  return <I18nProvider><NewFolderDialogFrame state={state} /></I18nProvider>;
}

export function NewFolderDialogFixture() {
  const state = new URLSearchParams(location.search).get("state") ?? location.hash.slice(1);
  return fixture(newFolderDialogState(state));
}

export const newFolderDialogFixtures = newFolderDialogStates.map((state): [string, typeof NewFolderDialogFixture] => [
  state.id,
  () => fixture(state),
]);
