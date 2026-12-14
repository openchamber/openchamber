import { cleanup, host, platform, signal, View } from "nsh";
import type { GitRemote } from "@/lib/gitApi";

import { locale, showLocale } from "../../src/lib/i18n";
import { GitPanelSyncActions } from "../../src/ui/git-panel-sync-actions";
import { gitPanelSyncActionsLocale, gitPanelSyncActionsStates } from "../../src/ui/git-panel-sync-actions.states";
import type { GitPanelSyncActionsState } from "../../src/ui/git-panel-sync-actions.states";
import { probe } from "../probe";

function SyncFrame({ state }: { state: GitPanelSyncActionsState }) {
  const { id, width, direction, props, canRemoveRemote } = state;
  const inSpace = signal(state.inSpace);
  const removingRemoteName = signal(props.removingRemoteName);
  if (state.inSpace) {
    cleanup(host.on("git-panel-sync-actions:space", (value) => inSpace.set(value === true)));
  }
  const recordRemote = (action: string) => (remote: GitRemote) => probe(`${id}:${action}:${JSON.stringify(remote)}`)();
  return (
    <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
      <GitPanelSyncActions
        {...props}
        testID={id}
        inSpace={inSpace()}
        removingRemoteName={removingRemoteName()}
        onFetch={recordRemote("fetch")}
        onPull={recordRemote("pull")}
        onSync={recordRemote("sync")}
        onPublish={probe(`${id}:publish`)}
        onChooseSyncTargets={probe(`${id}:choose`)}
        onRemoveRemote={canRemoveRemote ? (remote) => {
          recordRemote("remove")(remote);
          removingRemoteName.set(remote.name);
        } : undefined}
      />
    </View>
  );
}

export function GitPanelSyncActionsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(gitPanelSyncActionsLocale);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === gitPanelSyncActionsLocale ? [gitPanelSyncActionsStates.slice(0, 10), gitPanelSyncActionsStates.slice(10)].map((states) => (
        <View class="items-start gap-3">
          {states.map((state) => <SyncFrame state={state} />)}
        </View>
      )) : null}
    </View>
  );
}
