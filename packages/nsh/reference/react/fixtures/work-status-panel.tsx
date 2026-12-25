import { useLayoutEffect, useState } from "react";

import { WorkStatusPanel } from "@/components/chat/work-status/WorkStatusPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useI18n, useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";

import { hiddenEverything, hiddenExceptSubagents, hiddenExceptTelemetry, panelFixtures } from "../../../src/ui/work-status-panel.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

function Samples() {
  const { t, label } = useI18n();
  const [noSession, setNoSession] = useState(false);
  const overlayOpen = useUIStore((state) => state.workStatusOverlayOpen);
  return (
    <TooltipProvider>
      <Tagger apply={(root) => {
        for (const { id } of panelFixtures) {
          const panel = root.querySelector(`[data-testid="${id}"]`);
          panel?.querySelector("button[aria-label]")?.setAttribute("data-testid", `${id}-choose`);
          [...panel?.querySelectorAll("button") ?? []].find((node) => node.textContent === t("chat.workStatus.sections.open"))
            ?.setAttribute("data-testid", `${id}-choose-empty`);
          [...panel?.querySelectorAll("span") ?? []].find((node) => node.textContent === t("chat.workStatus.sections.allHidden"))
            ?.setAttribute("data-testid", `${id}-empty`);
        }
      }} />
      <PortalsInFixture />
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        <div className="flex flex-wrap gap-2">
          <button type="button" data-testid="work-panel-hide" onClick={() => {
            setNoSession(true);
            useUIStore.setState({ workStatusHiddenSections: hiddenEverything });
          }}>Hide all</button>
          <button type="button" data-testid="work-panel-no-data" onClick={() => {
            setNoSession(true);
            useUIStore.setState({ workStatusHiddenSections: hiddenExceptSubagents });
          }}>No session</button>
          <button type="button" data-testid="work-panel-outside">Outside</button>
          <button type="button" data-testid="work-panel-hebrew" onClick={() => void useI18nStore.getState().setLocale("he")}>{label("he")}</button>
        </div>
        {panelFixtures.map(({ id, width, direction, overlay, visible, ...props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} className="relative" style={{ width, height: 240 }}>
            <Tag id={id}>
              <WorkStatusPanel {...props} overlay={overlay} visible={visible && (!overlay || overlayOpen)}
                sessionId={noSession ? null : "work-panel-session"} directory={null} repositoryEnabled={false} />
            </Tag>
          </div>
        ))}
      </div>
    </TooltipProvider>
  );
}

export function WorkStatusPanelFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const { isMobile, workStatusHiddenSections, workStatusOverlayOpen, workStatusScrollTop } = useUIStore.getState();
    useUIStore.setState({ isMobile: false, workStatusHiddenSections: hiddenExceptTelemetry, workStatusOverlayOpen: true, workStatusScrollTop: 0 });
    setReady(true);
    return () => useUIStore.setState({ isMobile, workStatusHiddenSections, workStatusOverlayOpen, workStatusScrollTop });
  }, []);
  return ready ? <LogoProviders><Samples /></LogoProviders> : null;
}
