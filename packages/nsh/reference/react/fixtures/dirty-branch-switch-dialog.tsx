import { useLayoutEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { DirtyBranchSwitchDialog } from "@/components/views/git/DirtyBranchSwitchDialog";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";

import { dirtyBranchSwitchDialogState, dirtyBranchSwitchFixtureResult } from "../../../src/ui/dirty-branch-switch-dialog.states";

const state = () => dirtyBranchSwitchDialogState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));

function tagDialog(frame: HTMLElement, id: string) {
  const tag = (el: Element | null | undefined, part?: string) =>
    el?.setAttribute("data-testid", part ? `${id}-${part}` : id);
  const popup = frame.querySelector('[data-slot="dialog-content"]');
  tag(popup);
  tag(frame.querySelector('[data-slot="dialog-overlay"]'), "backdrop");
  if (popup) {
    const body = popup.firstElementChild;
    const field = body?.children[1];
    const pushRow = body?.children[2];
    const actions = body?.children[3];
    const generate = field?.querySelector("button");
    const push = pushRow?.querySelector('[role="checkbox"]');
    const [revert, commit] = Array.from(actions?.children ?? []);
    tag(popup.querySelector('[data-slot="dialog-header"]'), "header");
    tag(popup.querySelector('[data-slot="dialog-title"]'), "title");
    tag(popup.querySelector('[data-slot="dialog-description"]'), "description");
    tag(field, "field");
    tag(field?.querySelector("input"), "message");
    tag(generate, "generate");
    tag(generate?.querySelector("svg.animate-spin"), "generate-spinner");
    tag(pushRow, "push-row");
    tag(push, "push");
    if (push?.getAttribute("aria-checked") === "true") tag(push.firstElementChild, "push-mark");
    else push?.firstElementChild?.removeAttribute("data-testid");
    tag(pushRow?.lastElementChild, "push-label");
    tag(actions, "actions");
    tag(revert, "revert");
    tag(revert?.querySelector("svg.animate-spin"), "revert-spinner");
    tag(commit, "commit");
    tag(commit?.querySelector("svg.animate-spin"), "commit-spinner");
    tag(popup.querySelector('[data-slot="dialog-close"]'), "close");
  }
  const tooltip = document.querySelector('[data-slot="tooltip-content"]');
  tag(tooltip, "generate-tooltip");
  const portal = Array.from(document.body.children).find((child) => tooltip && child.contains(tooltip));
  if (portal && !portal.contains(frame)) document.getElementById("fixture")?.append(portal);
  const toast = frame.querySelector("[data-sonner-toast]");
  toast?.setAttribute("data-testid", "toast-1");
  toast?.querySelector("[data-title]")?.setAttribute("data-testid", "toast-1-title");
  toast?.querySelector("[data-icon]")?.setAttribute("data-testid", "toast-1-icon");
  toast?.querySelector("[data-button]")?.setAttribute("data-testid", "toast-1-action");
  toast?.querySelector("[data-close-button]")?.setAttribute("data-testid", "toast-1-close");
}

function DialogFrame({ selected }: { selected: ReturnType<typeof state> }) {
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(selected.props.open);
  const { t, locale } = useI18n();

  useLayoutEffect(() => {
    if (locale !== selected.locale) void useI18nStore.getState().applyProfileLocale(selected.locale);
  }, [locale, selected.locale]);

  useLayoutEffect(() => {
    if (!frame) return;
    const update = () => tagDialog(frame, selected.id);
    const observer = new MutationObserver(update);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-checked"] });
    update();
    return () => observer.disconnect();
  }, [frame, selected.id]);

  return (
    <div
      ref={setFrame}
      dir={selected.direction}
      style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", width: selected.width, height: selected.height, background: "var(--background)" }}
    >
      {frame && locale === selected.locale ? (
        <OverlayContainerContext.Provider value={frame}>
          <div style={{ padding: 16 }}>
            <Button data-testid={`${selected.id}-open`} variant="outline" size="sm" onClick={() => setOpen(true)}>
              {t("gitView.dirtySwitch.title")}
            </Button>
          </div>
          <DirtyBranchSwitchDialog
            {...selected.props}
            open={open}
            onOpenChange={setOpen}
            onGenerateMessage={() => dirtyBranchSwitchFixtureResult(selected.outcome)}
            onCommitAndSwitch={async () => {
              await dirtyBranchSwitchFixtureResult(selected.outcome);
              setOpen(false);
            }}
            onRevertAndSwitch={async () => {
              await dirtyBranchSwitchFixtureResult(selected.outcome);
              setOpen(false);
            }}
          />
          <Toaster />
        </OverlayContainerContext.Provider>
      ) : null}
    </div>
  );
}

export function DirtyBranchSwitchDialogFixture() {
  const [selected, setSelected] = useState(state);
  useLayoutEffect(() => {
    const select = () => setSelected(state());
    window.addEventListener("hashchange", select);
    return () => window.removeEventListener("hashchange", select);
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <DialogFrame key={selected.id} selected={selected} />
      </TooltipProvider>
    </I18nProvider>
  );
}
