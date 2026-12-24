import { useLayoutEffect, useState } from "react";

import { StashesDialog } from "@/components/views/git/StashesDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import type { GitStashEntry } from "@/lib/api/types";

import { makeStashesFixtureGit, stashesDialogState } from "../../../src/ui/stashes-dialog.states";
import type { StashesDialogState } from "../../../src/ui/stashes-dialog.states";
import { Tagger } from "./tag";

function StashesFrame({ state }: { state: StashesDialogState }) {
  const { t } = useI18n();
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(state.props.open);
  const [runtime] = useState(() => {
    let entries: readonly GitStashEntry[] = [];
    const git = makeStashesFixtureGit(state, undefined, (next) => { entries = next; });
    return { git, entries: () => entries };
  });
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const saved = Object.getOwnPropertyDescriptor(window, "__OPENCHAMBER_RUNTIME_APIS__");
    Object.defineProperty(window, "__OPENCHAMBER_RUNTIME_APIS__", { configurable: true, value: { git: runtime.git } });
    setReady(true);
    return () => {
      if (saved) Object.defineProperty(window, "__OPENCHAMBER_RUNTIME_APIS__", saved);
      else Reflect.deleteProperty(window, "__OPENCHAMBER_RUNTIME_APIS__");
    };
  }, [runtime]);

  const tag = (root: HTMLElement) => {
    const set = (element: Element | null | undefined, part?: string) =>
      element?.setAttribute("data-testid", part ? `${state.id}-${part}` : state.id);
    const popup = root.querySelector('[data-slot="dialog-content"]');
    if (popup) {
      set(popup);
      set(popup.querySelector('[data-slot="dialog-title"]'), "title");
      set(popup.querySelector('[data-slot="dialog-description"]'), "description");
      const [message, search] = popup.querySelectorAll("input");
      set(message, "message");
      set(search, "search");
      set(message?.nextElementSibling, "create");
      set(message?.nextElementSibling?.querySelector(".animate-spin"), "create-busy");
      set(message?.parentElement?.nextElementSibling, "hint");
      const list = popup.querySelector(".overlay-scrollbar-wrapper");
      set(list, "list");
      const content = list?.querySelector(".overlay-scrollbar-target");
      const status = content?.querySelector(':scope > div[class~="py-8"], :scope > div[class~="py-10"]');
      if (status) set(status, status.classList.contains("py-10") ? "loading" : search?.value ? "no-results" : "empty");

      for (const row of content?.querySelectorAll(':scope > div[class~="-mx-2"]') ?? []) {
        const [name, details] = row.querySelectorAll("p");
        const entry = runtime.entries().find((stash) => (stash.message || t("gitView.stashes.untitled")) === name?.textContent);
        if (!entry) continue;
        const rowId = `row-${entry.ref}`;
        set(row, rowId);
        set(name, `${rowId}-name`);
        set(details, `${rowId}-details`);
        const [apply, pop, drop] = row.querySelectorAll("button");
        set(apply, `${rowId}-apply`);
        set(pop, `${rowId}-pop`);
        set(drop, `${rowId}-drop`);
        set(apply?.querySelector(".animate-spin"), `${rowId}-apply-busy`);
        set(pop?.querySelector(".animate-spin"), `${rowId}-pop-busy`);
        set(drop?.querySelector(".animate-spin"), `${rowId}-drop-busy`);
      }

      for (const tip of root.querySelectorAll('[data-slot="tooltip-content"]')) {
        const trigger = popup.querySelector(`[aria-describedby=${JSON.stringify(tip.id)}]`) ??
          popup.querySelector('[data-slot="tooltip-trigger"][data-popup-open]');
        const owner = trigger?.closest("[data-testid]")?.getAttribute("data-testid");
        if (owner?.endsWith("-details")) tip.setAttribute("data-testid", owner.replace(/-details$/, "-ref-tooltip"));
        else if (owner) tip.setAttribute("data-testid", `${owner}-tooltip`);
      }
    }
    set(root.querySelector("[data-sonner-toast]"), "notice");
  };

  return (
    <div ref={setFrame} dir={state.direction} className="min-h-screen bg-background text-foreground" style={{ width: state.width }}>
      {frame && ready ? (
        <OverlayContainerContext.Provider value={frame}>
          <Tagger apply={tag} />
          {open ? null : <Button data-testid={`${state.id}-open`} onClick={() => setOpen(true)}>{t("gitView.stashes.title")}</Button>}
          <TooltipProvider delayDuration={300} skipDelayDuration={150}>
            <StashesDialog {...state.props} open={open} onOpenChange={setOpen} />
          </TooltipProvider>
          <Toaster />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function StashesDialogFixture() {
  const params = new URLSearchParams(location.search);
  const state = stashesDialogState(params.get("state") ?? params.get("from") ?? params.get("unit") ?? undefined);
  const [localized, setLocalized] = useState(useI18nStore.getState().locale === state.locale);
  useLayoutEffect(() => {
    if (!localized) void useI18nStore.getState().setLocale(state.locale).then(setLocalized);
  }, [localized, state.locale]);
  return localized ? <I18nProvider><StashesFrame state={state} /></I18nProvider> : null;
}
