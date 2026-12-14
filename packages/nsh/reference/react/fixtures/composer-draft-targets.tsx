import { ComposerDraftTargets } from "@/components/chat/composer/ui/ComposerDraftTargets";
import { TooltipProvider } from "@/components/ui/tooltip";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { composerDraftFolder, composerDraftTargetsStates } from "../../../src/ui/composer-draft-targets.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

function tag(root: HTMLElement) {
  for (const { id, body } of composerDraftTargetsStates) {
    if (!body) continue;
    const row = root.querySelector(`[data-testid="${id}"]`);
    const target = row?.querySelector(":scope > div");
    target?.setAttribute("data-testid", `${id}-${body}`);
    if (body !== "mobile") continue;
    for (const button of target?.querySelectorAll("button[aria-label]") ?? []) {
      const label = button.getAttribute("aria-label") ?? "";
      const picker = label === "Compiler" ? "project" : label === "Build Mac" ? "machine" : label.startsWith("main") ? "branch" : null;
      if (picker) button.setAttribute("data-testid", `${id}-mobile-${picker}`);
    }
  }
}

export function ComposerDraftTargetsFixture() {
  const params = new URLSearchParams(location.search);
  const theme = getDefaultTheme(params.get("scheme") === "dark");
  const folderPresent = params.get("state") === "folder-present" || location.hash === "#folder-present";
  const states = folderPresent ? composerDraftTargetsStates.filter(({ id }) => id === "vscode-folder-only") : composerDraftTargetsStates;
  useState(() => {
    if (!folderPresent) return;
    const directoryOverride = "/repo/compiler";
    useSessionFoldersStore.setState({ foldersMap: { [directoryOverride]: [composerDraftFolder] } });
    const { newSessionDraft } = useSessionUIStore.getState();
    useSessionUIStore.setState({
      newSessionDraft: { ...newSessionDraft, open: true, target: "project", directoryOverride, targetFolderId: composerDraftFolder.id },
    });
  });
  return (
    <LogoProviders>
      <TooltipProvider>
        <PortalsInFixture />
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {states.map(({ id, width, direction, props }) => (
            <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
              <div data-testid={id} style={{ display: "flex", alignItems: "center", gap: 0 }}>
                <ComposerDraftTargets {...props} theme={theme} onOpenPicker={() => undefined} />
              </div>
            </div>
          ))}
        </div>
      </TooltipProvider>
    </LogoProviders>
  );
}
import { useState } from "react";

