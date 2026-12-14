import { useLayoutEffect, useState } from "react";

import { ContextRailSurfacesDialog } from "@/components/layout/ContextRailSurfacesDialog";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useUIStore } from "@/stores/useUIStore";

import { CONTEXT_RAIL_SETTINGS_PREFIX, contextRailSurfacesDialogStates } from "../../../src/ui/context-rail-surfaces-dialog.states";
import type { ContextRailSurfacesDialogState } from "../../../src/ui/context-rail-surfaces-dialog.states";
import { Tagger } from "./tag";

function RailDialogFrame({ state }: { state: ContextRailSurfacesDialogState }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(state.props.open);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!frame) return;
    const tagTooltip = () => {
      const handles = frame.querySelectorAll<HTMLButtonElement>("button[aria-describedby][data-testid]");
      for (const handle of handles) {
        const describedBy = handle.getAttribute("aria-describedby")?.split(/\s+/) ?? [];
        for (const id of describedBy) {
          const description = document.getElementById(id);
          if (description?.dataset.slot === "tooltip-content") description.dataset.testid = `${handle.dataset.testid}-tooltip`;
        }
      }
    };
    const observer = new MutationObserver(tagTooltip);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    tagTooltip();
    return () => observer.disconnect();
  }, [frame]);

  return (
    <div ref={setFrame} dir={state.direction} style={{ width: state.width, height: state.height, position: "relative", transform: "translateZ(0)" }}>
      <div style={{ padding: 16 }}>
        <Button data-testid={`${state.id}-trigger`} onClick={() => setOpen(true)}>{t("contextRail.configure.open")}</Button>
      </div>
      {frame ? (
        <OverlayContainerContext.Provider value={frame}>
          <ContextRailSurfacesDialog open={open} onOpenChange={setOpen} />
        </OverlayContainerContext.Provider>
      ) : null}
      <Tagger apply={() => {
        const popup = frame?.querySelector('[data-slot="dialog-content"]');
        if (!popup) return;
        popup.setAttribute("data-testid", state.id);
        for (const [selector, part] of [
          ['[data-slot="dialog-header"]', "header"],
          ['[data-slot="dialog-title"]', "title"],
          ['[data-slot="dialog-description"]', "description"],
        ]) {
          popup.querySelector(selector)?.setAttribute("data-testid", `${state.id}-${part}`);
        }
        frame?.querySelector('[data-slot="dialog-overlay"]')?.setAttribute("data-testid", `${state.id}-backdrop`);
        for (const row of popup.querySelectorAll<HTMLElement>(`[data-settings-item^="${CONTEXT_RAIL_SETTINGS_PREFIX}"]`)) {
          const id = row.dataset.settingsItem;
          if (!id) continue;
          row.dataset.testid = id;
          row.parentElement?.querySelector("button")?.setAttribute("data-testid", `${id}-reorder`);
        }
        const showAll = Array.from(popup.querySelectorAll("button")).find((button) => button.textContent === t("contextRail.configure.showAll"));
        if (showAll) {
          showAll.dataset.testid = `${state.id}-show-all`;
          showAll.parentElement?.setAttribute("data-testid", `${state.id}-footer`);
          const warning = showAll.previousElementSibling;
          if (warning?.textContent) warning.setAttribute("data-testid", `${state.id}-warning`);
        }
      }} />
    </div>
  );
}

function RailDialogReference({ state }: { state: ContextRailSurfacesDialogState }) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    window.__OPENCHAMBER_SURFACE__ = state.phone ? "mobile" : "desktop";
    useUIStore.setState({
      contextRailOrder: [...state.order],
      contextRailHiddenSurfaces: [...state.hidden],
      agentWorkflowFeatureAvailable: state.workflowsAvailable,
    });
    useGuestsStore.setState({ guests: [...state.guests], status: "ready", runtimeKey: getRuntimeKey() });
    if (useI18nStore.getState().locale === state.locale) {
      setReady(true);
    } else {
      void useI18nStore.getState().setLocale(state.locale).then(setReady);
    }
  }, [state]);
  return ready ? <I18nProvider><RailDialogFrame state={state} /></I18nProvider> : null;
}

export const contextRailSurfacesDialogFixtures = contextRailSurfacesDialogStates.map(
  (state) => [state.id, () => <RailDialogReference state={state} />] as const,
);
