import { useState } from "react";

import { MobileDraftTargetTriggers } from "@/components/chat/composer/ui/MobileDraftTargetTriggers";
import { I18nProvider } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useSessionDraftsStore } from "@/stores/useSessionDraftsStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { mobileDraftTargetCases } from "../../../src/ui/mobile-draft-target-triggers.states";
import { Tag, Tagger } from "./tag";

const selectedCase = () => new URLSearchParams(location.search).get("case") ?? undefined;

function tagControls(root: HTMLElement) {
  for (const { id, props, folderName, drafts } of mobileDraftTargetCases(selectedCase())) {
    const line = root.querySelector(`[data-testid="${id}"]`);
    if (!line) continue;
    const buttons = [...line.children].filter((child) => child.tagName === "BUTTON");
    const parts = [...(props.machineOptions?.length ? ["machine"] : []), "project", ...(props.showBranchSelector ? ["branch"] : [])];
    parts.forEach((part, index) => buttons[index]?.setAttribute("data-testid", `${id}-${part}`));
    if (folderName) line.querySelector(":scope > span")?.setAttribute("data-testid", `${id}-folder`);
    const end = line.lastElementChild;
    if (drafts?.length) end?.querySelector(":scope > button")?.setAttribute("data-testid", `${id}-drafts`);
    const kind = end?.querySelector('[role="group"]');
    kind?.setAttribute("data-testid", `${id}-kind`);
    const kindButtons = kind?.querySelectorAll("button");
    kindButtons?.[0]?.setAttribute("data-testid", `${id}-kind-session`);
    kindButtons?.[1]?.setAttribute("data-testid", `${id}-kind-lead`);
  }
}

export function MobileDraftTargetTriggersFixture() {
  const [states] = useState(() => {
    const cases = mobileDraftTargetCases(selectedCase());
    const selected = cases[0];
    const directory = selected?.props.selectedDirectory ?? null;
    const folderName = selected?.folderName;
    useSessionFoldersStore.setState({
      foldersMap: directory && folderName ? {
        [directory]: [{ id: "release", name: folderName, createdAt: 1, sessionIds: [] }],
      } : {},
    });
    useSessionUIStore.setState((state) => ({
      currentSessionId: null,
      newSessionDraft: {
        ...state.newSessionDraft,
        open: true,
        target: "project",
        selectedProjectId: selected?.props.selectedProject.id,
        directoryOverride: directory,
        targetFolderId: folderName ? "release" : undefined,
        pendingWorktreeRequestId: null,
        workDraftId: undefined,
        lead: selected?.lead,
      },
    }));
    useSessionDraftsStore.setState({ drafts: selected?.drafts ?? [], runtimeKey: getRuntimeKey() });
    return cases;
  });
  const theme = getDefaultTheme(new URLSearchParams(location.search).get("scheme") === "dark");
  return (
    <I18nProvider>
      <Tagger apply={tagControls} />
      <div className="flex flex-col items-start gap-3 bg-background p-4 text-foreground">
        {states.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <Tag id={id}><MobileDraftTargetTriggers {...props} theme={theme} onOpenPicker={() => {}} /></Tag>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
