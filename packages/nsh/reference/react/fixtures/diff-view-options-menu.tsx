import { DirectionProvider } from "@base-ui/react/direction-provider";
import { useLayoutEffect, useRef } from "react";

import { TooltipProvider } from "@/components/ui/tooltip";
import { DiffViewOptionsMenu } from "@/components/views/diffView/DiffViewOptionsMenu";
import { I18nProvider } from "@/lib/i18n";

import { DIFF_REVIEW_STEP, diffViewOptionsItems, diffViewOptionsMenuStates } from "../../../src/ui/diff-view-options-menu.states";
import type { DiffViewOptionsMenuState } from "../../../src/ui/diff-view-options-menu.states";

function tagParts(fixture: HTMLElement) {
  for (const state of diffViewOptionsMenuStates) {
    const trigger = fixture.querySelector(`[data-testid="${state.id}-frame"] .diff-toolbar__more`);
    trigger?.querySelector("button")?.setAttribute("data-testid", state.id);
    const tooltipID = trigger?.getAttribute("aria-describedby");
    if (tooltipID) document.getElementById(tooltipID)?.setAttribute("data-testid", `${state.id}-tooltip`);
  }
  const owner = fixture.querySelector('button[aria-expanded="true"]')?.getAttribute("data-testid");
  const state = diffViewOptionsMenuStates.find((entry) => entry.id === owner);
  const content = document.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]');
  if (!owner || !state || !content) return;
  content.setAttribute("data-testid", `${owner}-menu`);
  const items = Array.from(content.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]'));
  diffViewOptionsItems(state).forEach((item, index) => {
    items[index]?.setAttribute("data-testid", `${owner}-${item}`);
    const check = items[index]?.querySelector(":scope > svg.ms-auto");
    check?.setAttribute("data-testid", `${owner}-${item}-check`);
  });
  let portal: HTMLElement = content;
  while (portal.parentElement && portal.parentElement !== document.body) portal = portal.parentElement;
  if (portal.parentElement === document.body && portal !== fixture) fixture.append(portal);
}

function Tags() {
  useLayoutEffect(() => {
    const fixture = document.getElementById("fixture");
    if (!fixture) return;
    const run = () => {
      observer.disconnect();
      tagParts(fixture);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-expanded", "aria-describedby"] });
    };
    const observer = new MutationObserver(run);
    run();
    return () => observer.disconnect();
  }, []);
  return null;
}

function Row({ state }: { state: DiffViewOptionsMenuState }) {
  const toolbarRef = useRef<HTMLDivElement>(null);
  const toolbarAttributes = state.foldedReview && !state.foldedReview.unfolded ? { [DIFF_REVIEW_STEP]: "" } : {};
  return (
    <div ref={toolbarRef} {...toolbarAttributes} style={{ display: "flex", justifyContent: "flex-end" }}>
      <DiffViewOptionsMenu
        unreviewedOnly={state.unreviewedOnly}
        onChangeUnreviewedOnly={() => undefined}
        showAllRepositories={state.showAllRepositories}
        onChangeShowAllRepositories={() => undefined}
        diffWrapLines={state.diffWrapLines}
        onToggleWrapLines={() => undefined}
        diffHideWhitespace={state.diffHideWhitespace}
        onToggleHideWhitespace={() => undefined}
        currentLayoutForAllFiles={state.currentLayoutForAllFiles}
        onLayoutChange={() => undefined}
        showExpandCollapseAll={state.showExpandCollapseAll}
        anyExpanded={state.anyExpanded}
        onToggleExpandCollapseAll={state.omitExpandCallback ? undefined : () => undefined}
        showWalkthrough={state.showWalkthrough}
        onOpenWalkthrough={() => undefined}
        foldedReview={
          state.foldedReview
            ? {
                toolbarRef,
                step: DIFF_REVIEW_STEP,
                reviewSubmitting: state.foldedReview.reviewSubmitting,
                onStartReview: () => undefined,
                onOpenWalkthrough: () => undefined,
              }
            : undefined
        }
      />
    </div>
  );
}

export function DiffViewOptionsMenuFixture() {
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <Tags />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {diffViewOptionsMenuStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <DirectionProvider direction={state.direction}><Row state={state} /></DirectionProvider>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
