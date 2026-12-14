import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { MobileWorkspaceDrawer } from "@/apps/MobileWorkspaceDrawer";
import { useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import { Button } from "@/components/ui/button";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import type { MobileWorkspaceTab } from "@/lib/mobileWorkspaceTabs";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api";
import { mobileWorkspaceStates, workspaceDirectory, workspaceDrawer, workspaceInitialCommit, workspaceInitialDiff, workspaceSingleTab, workspaceTab } from "../../../src/ui/mobile-workspace-drawer.states";
import type { MobileWorkspaceState } from "../../../src/ui/mobile-workspace-drawer.states";
import { Tagger } from "./tag";

const sdk = OpenCode.make({ baseUrl: "https://workspace-fixture.invalid", fetch: () => new Promise<Response>(() => undefined) });
const pages = ["Review notes", "Release decision"].map((title, index) => ({
  receivedId: `fixture-page-${index}`, shareId: null, host: "fixture.test", status: "open" as const, kind: "ui",
  wantsAnswer: true, expiresAt: null, attemptsLeft: null, opened: false, title, createdAt: 1, answer: null,
  via: "account" as const, sender: { label: "Fixture sender", contact: "confirmed" as const },
}));

function Workspace() {
  const { t } = useI18n();
  const [state, setState] = useState<MobileWorkspaceState>("panel");
  const [tab, setTab] = useState<MobileWorkspaceTab>("status");
  const [open, setOpen] = useState(true);
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const select = (next: MobileWorkspaceState) => {
    useUIStore.setState({
      mobileWorkspaceHiddenTabs: next === "single" ? workspaceSingleTab : [],
      agentWorkflowFeatureAvailable: next === "workflows" || next === "covered",
    });
    useReceivedPagesStore.setState({ pages: next === "pages" ? pages : [], waitingForAnswer: next === "pages" ? pages : [] });
    useGuestsStore.setState({ status: next === "guest-error" ? "error" : "ready" });
    void useI18nStore.getState().setLocale(next === "rtl" ? "ar" : "en");
    setTab(workspaceTab(next));
    setOpen(next !== "closed");
    setState(next);
  };
  return (
    <div className="flex w-fit flex-col gap-2 bg-background p-4">
      <div className="flex flex-wrap gap-1">
        {mobileWorkspaceStates.map((item) => <Button key={item} data-testid={`workspace-state-${item}`} variant="ghost" size="xs" onClick={() => select(item)}>{item}</Button>)}
      </div>
      <div ref={setContainer} data-testid="workspace-frame" dir={state === "rtl" ? "rtl" : "ltr"} style={{ width: state === "rtl" ? 300 : 390, height: 580 }}>
        {container ? <OverlayContainerContext.Provider value={container}>
          <MobileWorkspaceDrawer open={open} closing={state === "closing"} onClose={() => setOpen(false)}
            tab={tab} onTabChange={setTab} covered={state === "covered"} variant={workspaceDrawer(state) ? "drawer" : "panel"}
            registerPreviewBackHandler={() => {}} pendingChangesDiff={state === "changes" ? workspaceInitialDiff : null}
            pendingChangesCommit={state === "commit" ? workspaceInitialCommit : null} onOpenPlan={() => {}} onOpenReceivedPage={() => {}} />
        </OverlayContainerContext.Provider> : null}
      </div>
      <Tagger apply={(root) => {
        const frame = root.querySelector('[data-testid="workspace-frame"]');
        const panel = frame?.firstElementChild;
        const dialog = document.querySelector("#mobile-surface-root > section");
        dialog?.setAttribute("data-testid", "mobile-workspace-dialog");
        panel?.setAttribute("data-testid", "mobile-workspace-panel");
        const scope = workspaceDrawer(state) ? dialog : panel;
        scope?.firstElementChild?.setAttribute("data-testid", "mobile-workspace-header");
        scope?.querySelector("h2")?.setAttribute("data-testid", "mobile-workspace-single-tab");
        scope?.querySelector(`[aria-label="${CSS.escape(t("mobile.surface.closeAria"))}"]`)?.setAttribute("data-testid", "mobile-workspace-close");
        scope?.querySelector(`[aria-label="${CSS.escape(t("chat.workStatus.sections.open"))}"]`)?.setAttribute("data-testid", "mobile-workspace-sections");
        const labels = [["files", t("mobile.menu.files")], ["terminal", t("mobile.menu.terminal")], ["status", t("chat.workStatus.ariaLabel")]];
        const tabs = scope?.querySelectorAll('[role="tab"]') ?? [];
        for (const [id, label] of labels) {
          [...tabs].find((button) => button.getAttribute("aria-label") === label || button.textContent?.trim() === label)?.setAttribute("data-testid", `mobile-workspace-tabs-${id}`);
        }
      }} />
    </div>
  );
}

export function MobileWorkspaceDrawerFixture() {
  const [apis] = useState(createWebAPIs);
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const ui = useUIStore.getState();
    const directory = useDirectoryStore.getState().currentDirectory;
    const guests = useGuestsStore.getState();
    const received = useReceivedPagesStore.getState();
    useUIStore.setState({ isMobile: true, mobileWorkspaceTabOrder: [], mobileWorkspaceHiddenTabs: [] });
    useDirectoryStore.setState({ currentDirectory: workspaceDirectory });
    useGuestsStore.setState({ status: "ready", guests: [] });
    setReady(true);
    return () => {
      useUIStore.setState(ui, true);
      useDirectoryStore.setState({ currentDirectory: directory });
      useGuestsStore.setState(guests, true);
      useReceivedPagesStore.setState(received, true);
    };
  }, []);
  return ready ? <RuntimeAPIContext.Provider value={apis}><I18nProvider><SyncProvider sdk={sdk} directory={workspaceDirectory}>
    <Workspace />
  </SyncProvider></I18nProvider></RuntimeAPIContext.Provider> : null;
}
