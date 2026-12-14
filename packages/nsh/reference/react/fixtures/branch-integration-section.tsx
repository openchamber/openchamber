import { useLayoutEffect, useRef, useState } from "react";

import { BranchIntegrationSection } from "@/components/views/git/BranchIntegrationSection";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";

import {
  branchIntegrationSectionColumns,
  branchIntegrationSectionOverlays,
} from "../../../src/ui/branch-integration-section.states";

type State = (typeof branchIntegrationSectionOverlays)[number];
const ignore = () => undefined;

function tag(element: Element | null | undefined, id: string) {
  element?.setAttribute("data-testid", id);
}

function tagBody(root: HTMLElement, state: State) {
  const { id, props } = state;
  const grid = root.querySelector(".grid-cols-2");
  const operations = grid?.querySelectorAll(":scope > button");
  tag(grid?.previousElementSibling, `${id}-operation-label`);
  for (const [index, operation] of ["merge", "rebase"].entries()) {
    const tile = operations?.[index];
    tag(tile, `${id}-${operation}`);
    tag(tile?.querySelector("span"), `${id}-${operation}-label`);
    tag(tile?.querySelector("p"), `${id}-${operation}-description`);
  }
  const picker = root.querySelector('[data-slot="dropdown-menu-trigger"]');
  tag(picker, `${id}-picker`);
  tag(picker?.previousElementSibling, `${id}-picker-label`);
  tag(root.querySelector('[data-slot="dialog-title"], header .typography-ui-header'), `${id}-title`);
  tag(root.querySelector('[data-slot="dialog-description"], header .typography-micro'), `${id}-description`);
  tag(root.querySelector(".oc-tile:not(button):not(.max-h-48)"), `${id}-summary`);
  const log = root.querySelector(".max-h-48.oc-tile");
  tag(log, `${id}-log`);
  log?.querySelectorAll(".space-y-2 > div").forEach((row, index) => tag(row, `${id}-log-${index}`));
  const footer = root.querySelector('[data-slot="dialog-footer"]');
  if (props.isOperating) {
    tag((footer ?? log?.nextElementSibling)?.querySelector("button"), `${id}-complete`);
  } else {
    const actions = (footer ?? root.querySelector(".pt-1.flex"))?.querySelectorAll("button");
    tag(actions?.[0], `${id}-${footer ? "cancel" : "reset"}`);
    tag(actions?.[1], `${id}-confirm`);
  }
}

function tagPicker(popup: Element, id: string) {
  tag(popup, `${id}-dropdown`);
  tag(popup.querySelector('[data-slot="command"]'), `${id}-branches-root`);
  tag(popup.querySelector('[data-slot="command-empty"]'), `${id}-branches-empty`);
  popup.querySelectorAll("[cmdk-group]").forEach((group, index) => {
    const heading = group.querySelector("[cmdk-group-heading]");
    tag(heading, `${id}-branches-group-${heading?.textContent ?? ""}`);
    const kind = index === 0 && heading?.textContent === "Local branches" ? "local" : "remote";
    group.querySelectorAll("[cmdk-item]").forEach((row) => {
      tag(row, `${id}-branches-${kind}-${row.textContent}`);
    });
  });
}

function Frame({ state, overlay = false }: { state: State; overlay?: boolean }) {
  const { id, width, direction, props } = state;
  const root = useRef<HTMLDivElement>(null);
  const [dialogContainer, setDialogContainer] = useState<HTMLDivElement | null>(null);
  const [operating, setOperating] = useState(props.isOperating && !props.defaultDialogOpen);

  useLayoutEffect(() => {
    if (!dialogContainer) return;
    let opened = false;
    let rebased = false;
    let pickerOpened = false;
    let searched = false;
    let focused = false;
    const apply = () => {
      if (!root.current) return;
      const trigger = root.current.querySelector<HTMLButtonElement>('[data-slot="tooltip-trigger"]');
      tag(trigger, `${id}-trigger`);
      const dialog = dialogContainer.querySelector<HTMLElement>('[data-slot="dialog-content"]');
      const body = dialog ?? root.current;
      tag(dialog, `${id}-dialog`);
      tag(dialog?.querySelector('[data-slot="dialog-close"]'), `${id}-close`);
      tagBody(body, state);

      if (props.defaultDialogOpen && trigger && !opened) {
        opened = true;
        trigger.click();
      }
      if (props.defaultOperation === "rebase" && !rebased) {
        const rebase = body.querySelectorAll<HTMLButtonElement>(".grid-cols-2 > button")[1];
        if (rebase) {
          rebased = true;
          rebase.click();
        }
      }
      if (props.defaultDialogOpen && dialog && props.isOperating && (props.defaultOperation !== "rebase" || rebased)) {
        setOperating(true);
      }
      if (props.defaultBranchDropdownOpen && !pickerOpened) {
        const picker = body.querySelector<HTMLButtonElement>('[data-slot="dropdown-menu-trigger"]');
        if (picker) {
          pickerOpened = true;
          picker.focus();
          picker.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
        }
      }
      if (props.tooltipOpen && trigger && !focused) {
        focused = true;
        trigger.focus();
      }
      if (!overlay) return;
      const portalScope = document.getElementById("fixture");
      const popup = document.querySelector('[data-slot="dropdown-menu-content"]');
      const tooltip = document.querySelector('[data-slot="tooltip-content"]');
      if (popup) {
        tagPicker(popup, id);
        const input = popup.querySelector("input");
        if (input && props.defaultBranchSearch && !searched) {
          searched = true;
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, props.defaultBranchSearch);
          input.dispatchEvent(new InputEvent("input", { bubbles: true }));
        }
      }
      tag(tooltip, `${id}-tooltip`);
      for (const part of [popup, tooltip]) {
        if (!part || !portalScope || portalScope.contains(part)) continue;
        const portal = [...document.body.children].find((child) => child.contains(part));
        if (portal) portalScope.append(portal);
      }
    };
    const observer = new MutationObserver(apply);
    observer.observe(overlay ? document.body : dialogContainer, { subtree: true, childList: true });
    apply();
    return () => observer.disconnect();
  }, [dialogContainer, id, overlay, props, state]);

  const {
    currentBranch, localBranches, remoteBranches, mode, disabled, operationLogs, defaultTargetBranch,
  } = props;
  return (
    <div ref={setDialogContainer} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
      <div ref={root} data-testid={id}>
        {dialogContainer ? (
          <OverlayContainerContext.Provider value={dialogContainer}>
            <BranchIntegrationSection
              {...{ currentBranch, localBranches, remoteBranches, mode, disabled, operationLogs, defaultTargetBranch }}
              isOperating={operating}
              onMerge={ignore}
              onRebase={ignore}
              onOperationComplete={ignore}
            />
          </OverlayContainerContext.Provider>
        ) : null}
      </div>
    </div>
  );
}

export function BranchIntegrationSectionFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {branchIntegrationSectionColumns.map((column) => (
            <div key={column[0].id} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {column.map((state) => <Frame key={state.id} state={state} />)}
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}

export const branchIntegrationSectionOverlayFixtures = branchIntegrationSectionOverlays.map((state) => [
  state.id,
  function BranchIntegrationOverlayFixture() {
    useLayoutEffect(() => {
      if (state.locale) void useI18nStore.getState().setLocale(state.locale);
    }, []);
    return (
      <I18nProvider>
        <TooltipProvider delayDuration={300} skipDelayDuration={150}>
          <div style={{ padding: "48px 16px 16px" }}>
            <Frame state={state} overlay />
          </div>
        </TooltipProvider>
      </I18nProvider>
    );
  },
] as const);
