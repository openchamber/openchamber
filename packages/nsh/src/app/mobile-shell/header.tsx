import { signal } from "nsh";

import { GLOBAL_SESSIONS_FULL_REFRESH_INTERVAL_MS } from "@/hooks/useGlobalSessionsPolling";
import type { Session } from "@/lib/opencode/model";
import { useMultiRunTitle } from "@/lib/multirun/useMultiRuns";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitStore, useIsGitRepo } from "@/stores/useGitStore";
import { refreshGlobalSessionsWhenShown } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionTurnActivity } from "@/sync/global-session-status";
import { useHasSessionTurnDuration } from "@/sync/session-turn-duration";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { memo, select, track } from "../../state/bind";
import { useTabletLayout } from "@/lib/device";
import { useHook } from "../../state/hooks/use-hook";
import { MobileHeader } from "../../ui/mobile-header";
import { sessionSwitcherSources, switcherNative } from "../session-switcher";
import type { SwitcherNative } from "../session-switcher";
import { compactDateLabel, sessionActivityTime } from "../session-switcher/switcher-items";
import { mobileRowState } from "../session-switcher/switcher-status";
import { mobileSessionMetadata } from "./session-metadata";

export type MobileShellHeaderProps = {
  covered?: boolean;
  sessionsButton?: Parameters<typeof MobileHeader>[0]["sessionsButton"];
  onOpenSessions: () => void;
  onOpenWorkspace: () => void;
  directory: string | null;
  liveSessionTitle: string | null;
  native?: SwitcherNative;
  testID?: string;
};

export function MobileShellHeader(props: MobileShellHeaderProps) {
  const switcherOpen = signal(false);
  const metadataOpen = signal(false);
  const native = switcherNative(props.native);
  const sources = sessionSwitcherSources({ enabled: switcherOpen, native });
  const runOverviewKey = select(useUIStore, (state) => state.runOverviewKey);
  const runTitle = useHook(() => useMultiRunTitle(runOverviewKey()));
  const storeDirectory = select(useDirectoryStore, (state) => state.currentDirectory);
  const currentDirectory = () => storeDirectory() || props.directory || null;
  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const effectiveDirectory = memo(() => {
    const id = currentSessionId();
    return (id ? track(useSessionUIStore).getDirectoryForSession(id) : null) || currentDirectory();
  });
  const metadata = mobileSessionMetadata({ sessionId: currentSessionId, directory: effectiveDirectory, open: metadataOpen });
  const isGitRepo = useHook(() => useIsGitRepo(effectiveDirectory()));
  const hasUncommittedChanges = memo(() => {
    const directory = effectiveDirectory();
    if (!directory || isGitRepo() !== true) return false;
    const status = track(useGitStore).directories.get(directory)?.status;
    return Boolean(status && !status.isClean);
  });

  const rowState = (sessionId: string) => {
    const activity = useHook(() => useSessionTurnActivity(sessionId));
    const status = () => sources().statusById?.get(sessionId);
    const turnActivity = () => activity() ?? status()?.activity ?? null;
    const hasDuration = useHook(() => useHasSessionTurnDuration(sessionId, turnActivity() !== null));
    return () => ({ ...mobileRowState(status()), turnActivity: turnActivity(), hasActivityDuration: hasDuration() });
  };

  const tabletLayout = useHook(() => useTabletLayout().enabled);
  return (
    <MobileHeader
      testID={props.testID}
      covered={props.covered}
      sessionsButton={props.sessionsButton}
      compactTitle={tabletLayout()}
      onOpenSessions={props.onOpenSessions}
      onOpenWorkspace={props.onOpenWorkspace}
      currentDirectory={currentDirectory()}
      liveSessionTitle={props.liveSessionTitle}
      hasUncommittedChanges={hasUncommittedChanges()}
      runTitle={runTitle() ?? null}
      metadataProps={metadata}
      onMetadataOpenChange={metadataOpen.set}
      onSwitcherOpenChange={switcherOpen.set}
      switcherProps={{
        items: switcherOpen() ? sources().items : [],
        useRowState: rowState,
        timeLabel: (session: Session) => sources().timeLabelById?.get(session.id) ?? compactDateLabel(sessionActivityTime(session)),
        onShown: () => { void refreshGlobalSessionsWhenShown(GLOBAL_SESSIONS_FULL_REFRESH_INTERVAL_MS); },
      }}
    />
  );
}
