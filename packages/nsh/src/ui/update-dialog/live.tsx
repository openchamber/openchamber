import type { Accessor } from "nsh";

import { UpdateDialog, type UpdateDialogProps } from "./index";

export function LiveUpdateDialog(props: { state: Accessor<UpdateDialogProps> }) {
  const state = () => props.state();
  return (
    <UpdateDialog
      open={state().open}
      locale={state().locale}
      info={state().info}
      runtimeType={state().runtimeType}
      downloading={state().downloading}
      downloaded={state().downloaded}
      installing={state().installing}
      progress={state().progress}
      error={state().error}
      idlePhase={state().idlePhase}
      idleReason={state().idleReason}
      idleRemainingMs={state().idleRemainingMs}
      webState={state().webState}
      unwritableDirectory={state().unwritableDirectory}
      stillRunningVersion={state().stillRunningVersion}
      t={(key, values) => state().t(key, values)}
      onOpenChange={(open) => state().onOpenChange(open)}
      onDownload={() => state().onDownload()}
      onRestart={() => state().onRestart()}
      onInstallWhenIdle={state().onInstallWhenIdle}
      onCancelIdleInstall={state().onCancelIdleInstall}
      onWebUpdate={state().onWebUpdate}
      onOpenExternal={state().onOpenExternal}
      onCopyCommand={state().onCopyCommand}
    />
  );
}
