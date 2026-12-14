import { useLayoutEffect, useState } from "react";
import type { CSSProperties } from "react";
import { Popover } from "@base-ui/react/popover";

import { ReadOnlyPromptBanner } from "@/components/chat/column/ReadOnlyPromptBanner";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n } from "@/lib/i18n";
import ar from "@/lib/i18n/messages/ar";

import { actionLabelKey, leadingLabelKey, readOnlyPromptBannerStates, stopLabelKey } from "../../../src/ui/read-only-prompt-banner.states";
import type { ReadOnlyPromptBannerState } from "../../../src/ui/read-only-prompt-banner.states";
import { Tagger } from "./tag";

function tagBanners(root: HTMLElement) {
  for (const { id, leading, offline } of readOnlyPromptBannerStates) {
    const surface = root.querySelector(`[data-testid="${id}-frame"] .chat-input-column > div`);
    surface?.setAttribute("data-testid", id);
    surface?.querySelector('[data-slot="tooltip-trigger"]')?.setAttribute("data-testid", `${id}-stop`);
    const spans = surface?.querySelectorAll(":scope > span");
    if (leading) spans?.[0]?.setAttribute("data-testid", `${id}-leading`);
    spans?.[leading ? 1 : 0]?.setAttribute("data-testid", `${id}-message`);
    if (offline) spans?.[leading ? 2 : 1]?.setAttribute("data-testid", `${id}-reconnect`);
  }
}

function tagTooltip() {
  const root = document.getElementById("fixture");
  if (!root) return;
  const tag = () => {
    for (const trigger of root.querySelectorAll<HTMLElement>('[data-slot="tooltip-trigger"][aria-describedby]')) {
      const description = trigger.getAttribute("aria-describedby");
      const popup = description ? document.getElementById(description) : null;
      if (!popup || !trigger.dataset.testid) continue;
      popup.setAttribute("data-testid", `${trigger.dataset.testid.replace(/-stop$/, "")}-tooltip`);
    }
  };
  const observer = new MutationObserver(tag);
  observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
  tag();
  return () => observer.disconnect();
}

function Frame({ state }: { state: ReadOnlyPromptBannerState }) {
  const { id, width, direction, text, stop, leading, action } = state;
  const { t } = useI18n();
  const translate = (key: Exclude<typeof text, ""> | typeof stopLabelKey | typeof leadingLabelKey | typeof actionLabelKey) =>
    direction === "rtl" ? ar[key] : t(key);
  const [stopped, setStopped] = useState(false);
  const [actionTaken, setActionTaken] = useState(false);
  const frameStyle: CSSProperties & { "--padding-scale"?: number } = { width, "--padding-scale": state.paddingScale };

  return (
    <div dir={direction} data-testid={`${id}-frame`} data-chat-width={state.wider ? "wider" : undefined} style={frameStyle}>
      <ReadOnlyPromptBanner
        text={text ? translate(text) : ""}
        stopLabel={stop === "named" ? translate(stopLabelKey) : undefined}
        onStop={stop && !stopped ? () => setStopped(true) : undefined}
        leading={leading ? <span>{translate(leadingLabelKey)}</span> : undefined}
        action={action && !actionTaken ? (
          <Button data-testid={`${id}-action`} size="sm" variant="ghost" onClick={() => setActionTaken(true)}>
            {translate(actionLabelKey)}
          </Button>
        ) : undefined}
      />
    </div>
  );
}

function BannerFixture({ offline: initialOffline }: { offline: boolean }) {
  const [offline, setOffline] = useState(initialOffline);
  useLayoutEffect(() => {
    const previous = useConnectionRecoveryStore.getState().actionsUnavailable;
    useConnectionRecoveryStore.setState({ actionsUnavailable: offline });
    return () => useConnectionRecoveryStore.setState({ actionsUnavailable: previous });
  }, [offline]);
  useLayoutEffect(tagTooltip, []);

  return (
    <I18nProvider>
      <TooltipProvider>
        <Tagger apply={tagBanners} />
        <Popover.Root>
          <Popover.Portal keepMounted container={document.getElementById("fixture")}>
            <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
              <Button data-testid="read-only-prompt-banner-connection-toggle" size="sm" variant="outline" onClick={() => setOffline(!offline)}>{offline ? "Connect" : "Disconnect"}</Button>
              {readOnlyPromptBannerStates.filter((state) => Boolean(state.offline) === offline).map((state) => <Frame key={state.id} state={state} />)}
            </div>
          </Popover.Portal>
        </Popover.Root>
      </TooltipProvider>
    </I18nProvider>
  );
}

export function ReadOnlyPromptBannerFixture() {
  return <BannerFixture offline={false} />;
}

export function ReadOnlyPromptBannerOfflineFixture() {
  return <BannerFixture offline />;
}
