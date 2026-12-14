import { host, platform, signal, View } from "nsh";

import { setLocale } from "../../src/lib/i18n";
import { SessionDialogs } from "../../src/ui/session-dialogs";
import { sessionDialogCase, sessionDialogInput, sessionDialogsStates } from "../../src/ui/session-dialogs.states";
import { probe } from "../probe";

function sessionDialogsFixture(caseId?: string) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = sessionDialogCase(caseId ?? String(host.params.case ?? ""));
  if (state.rtl) void setLocale("ar");
  const request = signal(sessionDialogInput(state));
  const directory = signal(state.id === "directory");
  const showDeletionDialog = signal(true);
  return (
    <View testID="fixture" class="flex-1 w-full" style={{ direction: state.rtl ? "rtl" : "ltr" }}>
      <SessionDialogs
        testID={state.id}
        useMobileOverlay={state.narrow}
        directoryDialogOpen={directory()}
        onDirectoryDialogOpenChange={(open) => directory.set(open)}
        deleteDialog={request()}
        onCloseDeleteDialog={() => {
          probe(`close:${state.id}`)();
          request.set(null);
        }}
        onConfirmDelete={async (confirmation) => {
          probe(`confirm:${JSON.stringify(confirmation)}`)();
          if (host.params.pending === "true") return new Promise<boolean>(() => {});
          return host.params.result !== "failed";
        }}
        worktreeDisplayPath={request()?.worktree?.path.replace("/home/fixture", "~")}
        uncommittedCheck={state.check}
        canDeleteBranch={state.check !== "checking" && (state.branch === "local" || state.branch === "remote")}
        canRemoveRemoteBranches={state.branch === "remote"}
        keepSessionCount={state.keep ? state.count : 0}
        showDeletionDialog={showDeletionDialog()}
        setShowDeletionDialog={(show) => {
          showDeletionDialog.set(show);
          probe(`ask:${show}`)();
        }}
      />
    </View>
  );
}

export function SessionDialogsFixture() {
  return sessionDialogsFixture();
}

export const sessionDialogsVariants = sessionDialogsStates.slice(1).map(({ id }) => (
  [`session-dialogs-${id}`, () => sessionDialogsFixture(id)] as const
));
