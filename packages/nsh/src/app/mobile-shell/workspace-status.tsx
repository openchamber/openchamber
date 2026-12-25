import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { isChatDirectoryPath } from "@/lib/chatDirectories";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { useMobileAppActions } from "../../ui/mobile-app-scope";
import { MobileStatusPane } from "../../ui/mobile-status-pane";
import type { MobileStatusPaneProps } from "../../ui/mobile-status-pane";
import { unavailableWorkStatusSections } from "../../ui/unavailable-work-status-sections";
import { createWorkStatusSections } from "../chat/work-status-sections";
import type { WorkStatusSectionInputs, WorkStatusSources } from "../chat/work-status-sections";

type PaneState = Pick<MobileStatusPaneProps, "visible" | "onLeave" | "sectionsDialogOpen" | "onSectionsDialogOpenChange">;

export type MobileWorkspaceStatusProps = PaneState & {
  sessionId: string | null;
  directory: string | null;
  sources?: WorkStatusSources;
  testID?: string;
};

export function MobileWorkspaceStatus(props: MobileWorkspaceStatusProps) {
  const draftDirectory = useHook(() => useEffectiveDirectory() ?? null);
  const directory = () => (props.sessionId ? props.directory : draftDirectory());
  const repositoryEnabled = () => !isChatDirectoryPath(directory() ?? undefined);
  const readSession = () => (props.visible ? props.sessionId : null);
  const working = select(useGlobalSessionStatusStore, (state) => props.sessionId !== null && state.activeSessionIds.has(props.sessionId));
  const data = createWorkStatusSections({
    sessionId: readSession,
    directory,
    visible: () => props.visible || props.sectionsDialogOpen,
    usageVisible: () => false,
    working,
    repositoryEnabled,
  }, props.sources)();
  const app = useMobileAppActions();
  const sections: WorkStatusSectionInputs = {
    get primary() { return { ...data.primary, mobile: app() }; },
    get goal() { return data.goal; },
    get telemetry() { return data.telemetry; },
    get tasks() { return data.tasks; },
    get subagents() { return data.subagents; },
    get workflows() { return data.workflows; },
    get context() { return data.context; },
  };
  const unavailable = unavailableWorkStatusSections(() => props.sessionId);
  return (
    <MobileStatusPane
      testID={props.testID}
      visible={props.visible}
      onLeave={props.onLeave}
      sectionsDialogOpen={props.sectionsDialogOpen}
      onSectionsDialogOpenChange={props.onSectionsDialogOpenChange}
      sessionId={props.sessionId}
      directory={directory()}
      repositoryEnabled={repositoryEnabled()}
      unavailableSections={unavailable()}
      sections={sections}
    />
  );
}
