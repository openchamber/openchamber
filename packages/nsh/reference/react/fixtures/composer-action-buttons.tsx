import { useLayoutEffect, useState } from "react";

import { ComposerActionButtons } from "@/components/chat/composer/ui/ComposerActionButtons";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import type { VSCodeBootstrapConfig } from "@/lib/vscodeBootstrap";
import { useMessageQueueStore } from "@/stores/messageQueueStore";

import { composerActionButtonsInsets, composerActionButtonsStates } from "../../../src/ui/composer-action-buttons.states";
import type { ComposerActionButtonsState } from "../../../src/ui/composer-action-buttons.states";
import { PortalsInFixture } from "./portals";

const { horizontal, vertical, gap, actionGap } = composerActionButtonsInsets;

function tag(root: HTMLElement) {
  for (const row of root.querySelectorAll<HTMLElement>("[data-actions]")) {
    const id = row.dataset.actions;
    row.querySelector(":scope > .typography-meta")?.setAttribute("data-testid", `${id}-reason`);
    for (const button of row.querySelectorAll("button")) {
      const icon = button.querySelector("svg");
      const iconName = icon?.querySelector("use")?.getAttribute("href")?.replace("#oc-", "") ?? "stop-icon";
      const action = iconName === "stop-icon" ? "stop" : "send";
      const actionId = `${id}-${action}`;
      button.setAttribute("data-testid", actionId);
      icon?.setAttribute("data-testid", `${id}-${iconName}`);
      button.querySelector(".oc-action-disc")?.setAttribute("data-testid", `${actionId}-disc`);

      const trigger = button.closest('[data-slot="tooltip-trigger"]');
      trigger?.setAttribute("data-action-tooltip", `${actionId}-tooltip`);
    }
  }
  const active = root.querySelector<HTMLElement>("[data-action-tooltip][data-popup-open]");
  const tooltip = document.querySelector<HTMLElement>('[data-slot="tooltip-content"][data-open]:not([data-testid])');
  if (active?.dataset.actionTooltip && tooltip) {
    tooltip.setAttribute("data-testid", active.dataset.actionTooltip);
  }
}

function TagActions({ focusOpen }: { focusOpen: string | undefined }) {
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const observer = new MutationObserver(() => tag(root));
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"] });
    tag(root);
    if (focusOpen) root.querySelector<HTMLElement>(`[data-testid="${focusOpen}"]`)?.focus();
    return () => observer.disconnect();
  }, [focusOpen]);
  return null;
}

function ActionsFixture({ mode }: { mode: ComposerActionButtonsState["mode"] }) {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const host: Window & { __VSCODE_CONFIG__?: VSCodeBootstrapConfig } = window;
    const config = host.__VSCODE_CONFIG__;
    const { actionsUnavailable } = useConnectionRecoveryStore.getState();
    const { followUpBehavior } = useMessageQueueStore.getState();
    const { locale, dictionary } = useI18nStore.getState();
    if (mode === "vscode") host.__VSCODE_CONFIG__ = {};
    useConnectionRecoveryStore.setState({ actionsUnavailable: mode === "offline" });
    useMessageQueueStore.setState({ followUpBehavior: mode === "steer" ? "steer" : "queue" });
    if (mode === "offline") useI18nStore.setState({ locale: "ar", dictionary: arabic });
    setReady(true);
    return () => {
      host.__VSCODE_CONFIG__ = config;
      useConnectionRecoveryStore.setState({ actionsUnavailable });
      useMessageQueueStore.setState({ followUpBehavior });
      if (mode === "offline") useI18nStore.setState({ locale, dictionary });
    };
  }, [mode]);

  if (!ready) return null;
  return (
    <I18nProvider>
      <TooltipProvider delayDuration={300} skipDelayDuration={150}>
        <div dir="ltr" style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap, padding: `${vertical}px ${horizontal}px` }}>
          {composerActionButtonsStates.filter((state) => state.mode === mode).map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} className="oc-surface-floating oc-composer-surface" style={{ width }}>
              <form
                data-testid={id}
                data-actions={id}
                style={{ display: "flex", alignItems: "center", gap: actionGap }}
                onSubmit={(event) => event.preventDefault()}
              >
                <ComposerActionButtons {...props} onPrimaryAction={() => undefined} onAbort={() => undefined} />
              </form>
            </div>
          ))}
        </div>
        <TagActions focusOpen={composerActionButtonsStates.find((state) => state.mode === mode && state.props.openTooltip)?.id.concat("-send")} />
        <PortalsInFixture />
      </TooltipProvider>
    </I18nProvider>
  );
}

export const ComposerActionButtonsFixture = () => <ActionsFixture mode="online" />;
export const ComposerActionButtonsOfflineFixture = () => <ActionsFixture mode="offline" />;
export const ComposerActionButtonsSteerFixture = () => <ActionsFixture mode="steer" />;
export const ComposerActionButtonsVSCodeFixture = () => <ActionsFixture mode="vscode" />;
