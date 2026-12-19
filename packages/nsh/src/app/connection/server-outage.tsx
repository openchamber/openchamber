import { cleanup, signal } from "nsh";

import { useReachedCurrentServer } from "@/components/connection/connectionRecovery";
import { buildDiagnosticLog } from "@/lib/diagnostics/export";
import { isDesktopLocalOriginActive, isDesktopShell, restartDesktopApp } from "@/lib/desktop";
import { restartOpenCodeWithFeedback } from "@/lib/restartOpenCode";
import { checkServerAvailability, useServerAvailabilityStore } from "@/lib/serverAvailability";

import { translateUi } from "../../lib/i18n/ui-translate";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { ConnectionNoticeHost } from "../../ui/connection-notice-host";
import { ServerUnavailableScreen } from "../../ui/server-unavailable-screen";
import { chatActionUnavailable } from "./action-availability";

const composerNotices = signal(0);

function Outage(props: { inComposer: boolean }) {
  const unavailable = select(useServerAvailabilityStore, (state) => state.unavailable);
  const checking = select(useServerAvailabilityStore, (state) => state.checking);
  const warm = useHook(useReachedCurrentServer);
  return (
    <ServerUnavailableScreen
      testID={props.inComposer ? "server-outage-composer" : "server-outage"}
      apis={{ settings: {} }}
      unavailable={unavailable()}
      checking={checking()}
      warm={warm()}
      warmOnly={props.inComposer}
      restartAction={unavailable() === "opencode" ? "opencode" : isDesktopLocalOriginActive() ? "app" : null}
      remoteDesktop={isDesktopShell() && !isDesktopLocalOriginActive()}
      runRestart={async (kind) => {
        if (kind === "app") await restartDesktopApp();
        else await restartOpenCodeWithFeedback(translateUi);
      }}
      checkServerAvailability={checkServerAvailability}
      buildDiagnosticLog={buildDiagnosticLog}
      noticeHost={props.inComposer ? (notice) => notice : undefined}
    />
  );
}

export function ServerOutage() {
  return <>{() => chatActionUnavailable() && composerNotices() > 0 ? null : <Outage inComposer={false} />}</>;
}

export function ComposerOutageNotice() {
  composerNotices.update((count) => count + 1);
  cleanup(() => composerNotices.update((count) => count - 1));
  return <ConnectionNoticeHost notice={chatActionUnavailable() ? <Outage inComposer /> : null} />;
}
