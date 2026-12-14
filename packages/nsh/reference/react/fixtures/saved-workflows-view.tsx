import { useLayoutEffect, useState } from "react";

import { SavedWorkflowTriggers } from "@/components/chat/workflows/SavedWorkflowsView";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useSavedWorkflowsStore } from "@/lib/workflows/saved";

import {
  SAVED_WORKFLOWS_DIRECTORY,
  SAVED_WORKFLOWS_ERROR,
  savedWorkflowsViewColumns,
  savedWorkflowsViewStates,
  type SavedWorkflowsViewState,
} from "../../../src/ui/saved-workflows-view.states";

const savedPath = "/api/openchamber/workflows/saved";

function useFixtureRequests() {
  useLayoutEffect(() => {
    const fetch = globalThis.fetch;
    const before = useSavedWorkflowsStore.getState().byDirectory;
    const workflows = new Map(savedWorkflowsViewStates.map(({ workflow }) => [workflow.name, workflow]));
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      if (url.pathname === savedPath && url.searchParams.get("directory") === SAVED_WORKFLOWS_DIRECTORY) {
        return Response.json({ workflows: [...workflows.values()] });
      }
      if (url.pathname === `${savedPath}/triggers` && (init?.method ?? (input instanceof Request ? input.method : "GET")) === "POST") {
        const request = input instanceof Request ? new Request(input, init) : new Request(url, init);
        const { name, enabled, directory, fingerprint } = await request.json();
        const workflow = workflows.get(name);
        if (directory !== SAVED_WORKFLOWS_DIRECTORY || !workflow || workflow.fingerprint !== fingerprint || (enabled !== true && enabled !== false)) {
          return Response.json({ error: SAVED_WORKFLOWS_ERROR }, { status: 409 });
        }
        const write = savedWorkflowsViewStates.find((state) => state.workflow.name === name)?.write;
        if (write === "hold") return new Promise<Response>(() => {});
        if (write === "fail") return Response.json({ error: SAVED_WORKFLOWS_ERROR }, { status: 409 });
        workflows.set(name, { ...workflow, approval: enabled ? "on" : "off" });
        return Response.json({});
      }
      return fetch(input, init);
    };
    return () => {
      globalThis.fetch = fetch;
      useSavedWorkflowsStore.setState({ byDirectory: before });
    };
  }, []);
}

function useFixtureTags() {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;

    const tag = (node: Element | null | undefined, id: string) => node?.setAttribute("data-testid", id);
    const apply = () => {
      for (const { id } of savedWorkflowsViewStates) {
        const view = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
        if (!view) continue;
        tag(view, id);
        const header = view.querySelector(":scope > .items-center.gap-2");
        tag(header?.querySelector("span.shrink-0.typography-micro"), `${id}-state`);
        const track = header?.querySelector('[role="switch"]');
        tag(track, `${id}-switch`);
        tag(track?.firstElementChild, `${id}-switch-thumb`);
        tag(track?.querySelector("[data-spinner]"), `${id}-switch-spinner`);

        const tipId = header?.querySelector('[data-slot="tooltip-trigger"]')?.getAttribute("aria-describedby");
        const tip = tipId ? document.getElementById(tipId) : null;
        tag(tip, `${id}-switch-tip`);
        const portal = tip?.closest("[data-base-ui-portal]");
        if (portal && !root.contains(portal)) root.append(portal);

        const lines = view.querySelectorAll(":scope > .flex.min-w-0.flex-col, :scope > .flex.items-center.gap-1\\.5:not([title])");
        lines.forEach((line, index) => {
          const lineId = `${id}-trigger-${index}`;
          tag(line, lineId);
          const row = line.querySelector(":scope > .items-center.typography-micro");
          tag(row?.querySelector(".truncate"), `${lineId}-label`);
          tag(row?.querySelector("[aria-hidden]:not(svg)"), `${lineId}-separator`);
          tag(row?.querySelector(".shrink-0.text-foreground"), `${lineId}-next`);
          tag(line.querySelector(":scope > div[title]"), `${lineId}-error`);
        });
        tag(view.querySelector(":scope > .items-start.typography-micro"), `${id}-webhook-warning`);
        tag(view.querySelector(":scope > div.typography-micro:not(.flex)"), `${id}-outdated`);
        tag(view.querySelector(":scope > div[title].flex.items-center"), `${id}-last-fire`);
        tag(view.querySelector(":scope > .mt-1"), `${id}-webhook-section`);
      }

      const popup = document.querySelector('[data-slot="dialog-content"]');
      const title = popup?.querySelector('[data-slot="dialog-title"]');
      const owner = savedWorkflowsViewStates.find(({ workflow }) => title?.textContent?.includes(workflow.name));
      if (popup && owner) {
        const id = `${owner.id}-confirm`;
        tag(popup, `${id}-popup`);
        tag(popup.querySelector('[data-slot="dialog-header"]'), `${id}-header`);
        tag(title, `${id}-title`);
        tag(popup.querySelector('[data-slot="dialog-description"]'), `${id}-message`);
        const footer = popup.querySelector('[data-slot="dialog-footer"]');
        tag(footer, `${id}-footer`);
        const buttons = footer?.querySelectorAll("button");
        tag(buttons?.[0], `${id}-decline`);
        tag(buttons?.[1], `${id}-action`);
      }

      const toast = root.querySelector("[data-sonner-toast]");
      const id = "saved-workflows-view-failed-toast";
      tag(toast, id);
      tag(toast?.querySelector("[data-icon]"), `${id}-icon`);
      tag(toast?.querySelector("[data-title]"), `${id}-title`);
      tag(toast?.querySelector("[data-description]"), `${id}-description`);
      tag(toast?.querySelector("[data-button]"), `${id}-action`);
      tag(toast?.querySelector("[data-close-button]"), `${id}-close`);
    };
    const observer = new MutationObserver(apply);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["aria-describedby"],
    });
    apply();
    return () => observer.disconnect();
  }, []);
}

function WorkflowFrame({ state }: { state: SavedWorkflowsViewState }) {
  const workflow = useSavedWorkflowsStore((store) =>
    store.byDirectory[SAVED_WORKFLOWS_DIRECTORY]?.find(({ name }) => name === state.workflow.name) ?? state.workflow,
  );
  return (
    <div dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
      <SavedWorkflowTriggers directory={SAVED_WORKFLOWS_DIRECTORY} workflow={workflow} />
    </div>
  );
}

function Matrix() {
  useFixtureRequests();
  useFixtureTags();
  const [overlay, setOverlay] = useState<HTMLDivElement | null>(null);
  const { locale, setLocale, t } = useI18n();
  return (
    <div dir="ltr" style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <OverlayContainerContext.Provider value={overlay}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
          {savedWorkflowsViewColumns.map((column) => (
            <div key={column[0].id} style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12 }}>
              {column.map((state) => <WorkflowFrame key={state.id} state={state} />)}
            </div>
          ))}
        </div>
      </OverlayContainerContext.Provider>
      <div data-testid={locale === "ar" ? "saved-workflows-view-arabic" : undefined}>
        <Button data-testid="saved-workflows-view-show-arabic" size="sm" variant="outline" onClick={() => setLocale("ar")}>
          {t("common.language.arabic")}
        </Button>
      </div>
      <Toaster />
      <div ref={setOverlay} style={{ display: "contents" }} />
    </div>
  );
}

export function SavedWorkflowsViewFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300}>
        <Matrix />
      </TooltipProvider>
    </I18nProvider>
  );
}
