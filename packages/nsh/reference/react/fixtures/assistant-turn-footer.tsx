import { useLayoutEffect, useRef, useState } from "react";

import { Icon } from "@/components/icon/Icon";
import { AssistantTurnFooter } from "@/components/chat/message/body/AssistantTurnFooter";
import { useFactsFit } from "@/components/chat/message/useFactsFit";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncContext, SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { assistantTurnFooterStates, type AssistantTurnFooterState } from "../../../src/ui/assistant-turn-footer.states";
import { PortalsInFixture } from "./portals";
import { Tag } from "./tag";

const noop = () => {};

function Footer({ state }: { state: AssistantTurnFooterState }) {
  const [open, setOpen] = useState(false);
  const factsRef = useRef<HTMLDivElement | null>(null);
  useFactsFit(factsRef);
  return (
    <AssistantTurnFooter
      footerFactsRef={factsRef}
      footerModelName={state.footerModelName}
      footerProviderID={state.footerProviderID}
      footerAgentName={state.footerAgentName}
      footerEffortLabel={state.footerEffortLabel}
      turnDurationText={state.turnDurationText}
      footerTimestamp={state.footerTimestamp}
      alwaysShowMessageActions={state.alwaysShowMessageActions ?? false}
      isTouchContext={state.isTouchContext}
      actionSheetOpen={open}
      setActionSheetOpen={(next) => {
        document.querySelector(`[data-testid="${state.id}-frame"]`)?.toggleAttribute("data-sheet-open", next);
        setOpen(next);
      }}
      actionButtons={
        <>
          <Button variant="ghost" size="icon" aria-label="Copy" data-testid={`${state.id}-action-copy`}>
            <Icon name="check" className="h-3.5 w-3.5" />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Retry" data-testid={`${state.id}-action-retry`}>
            <Icon name="refresh" className="h-3.5 w-3.5" />
          </Button>
        </>
      }
      isMiniChatSurface={state.isMiniChatSurface ?? false}
      isLastAssistantInTurn={state.isLastAssistantInTurn}
      hasStopFinish={state.hasStopFinish}
      turnGroupingContext={state.turnGroupingContext}
      footerSheetActions={[
        { id: "copy", label: "Copy message", icon: <Icon name="check" />, onSelect: noop },
        { id: "fork", label: "Fork from here", icon: <Icon name="refresh" />, disabled: true, onSelect: noop },
      ]}
    />
  );
}

function tagFooterParts(root: HTMLElement) {
    for (const state of assistantTurnFooterStates) {
      const footer = root.querySelector(`[data-testid="${state.id}"]`);
      if (!footer) continue;
      const facts = footer.querySelector(".message-footer__facts");
      facts?.setAttribute("data-testid", `${state.id}-facts`);
      facts?.querySelector("[data-fact-model]")?.parentElement?.setAttribute("data-testid", `${state.id}-model`);
      facts?.querySelector('[data-fact-priority="0"]')?.setAttribute("data-testid", `${state.id}-effort`);
      facts?.querySelector('[data-fact-priority="1"]')?.setAttribute("data-testid", `${state.id}-agent`);
      const duration = facts?.querySelector(".tabular-nums");
      duration?.setAttribute("data-testid", `${state.id}-duration`);
      const durationTip = duration?.getAttribute("aria-describedby");
      if (durationTip) document.getElementById(durationTip)?.setAttribute("data-testid", `${state.id}-timestamp-tooltip`);
      if (!state.isMiniChatSurface && state.isLastAssistantInTurn && state.hasStopFinish) {
        const changes = footer.children[1];
        changes?.setAttribute("data-testid", `${state.id}-changes`);
        changes?.querySelectorAll("button").forEach((button, index) => button.setAttribute("data-testid", `${state.id}-changed-file-file-${index}`));
      }
      const group = footer.querySelector('div[data-message-action-group="true"]');
      group?.setAttribute("data-testid", `${state.id}-actions`);
      const more = footer.querySelector('button[data-message-action-group="true"]');
      more?.setAttribute("data-testid", `${state.id}-more`);
      if (footer.closest("[data-sheet-open]")) {
        const sheet = document.querySelector("#mobile-overlay-root [role='dialog']");
        sheet?.setAttribute("data-testid", `${state.id}-sheet`);
        for (const button of sheet?.querySelectorAll("button") ?? []) {
          if (button.textContent?.trim() === "Copy message") button.setAttribute("data-testid", `${state.id}-sheet-copy`);
          if (button.textContent?.trim() === "Fork from here") button.setAttribute("data-testid", `${state.id}-sheet-fork`);
        }
        if (state.footerTimestamp) {
          const timestamp = [...(sheet?.querySelectorAll("span") ?? [])].find((span) => span.textContent === state.footerTimestamp);
          timestamp?.parentElement?.setAttribute("data-testid", `${state.id}-sheet-timestamp`);
        }
      }
    }
    const overlay = document.getElementById("mobile-overlay-root");
    if (overlay?.parentElement === document.body) root.append(overlay);
}

export function AssistantTurnFooterFixture() {
  const [sync] = useState(() => {
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    return {
      childStores,
      runtimeKey,
      directory: "",
      sdk: opencodeClient.getSdkClient(),
      currentDirectory: { get: () => "", subscribe: () => () => undefined },
      messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
    };
  });
  useLayoutEffect(() => () => sync.messageLoader.dispose(), [sync]);
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const observer = new MutationObserver(() => {
      observer.disconnect();
      tagFooterParts(root);
      observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    });
    tagFooterParts(root);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    return () => observer.disconnect();
  }, []);
  return (
    <ThemeSystemProvider><I18nProvider><SyncRuntimeContext.Provider value={sync}><SyncContext.Provider value={sync}>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {assistantTurnFooterStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} className="group/message" style={{ width: state.width }}>
              <Tag id={state.id}>
                <Footer state={state} />
              </Tag>
            </div>
          ))}
        </div>
        <PortalsInFixture />
      </TooltipProvider>
    </SyncContext.Provider></SyncRuntimeContext.Provider></I18nProvider></ThemeSystemProvider>
  );
}
