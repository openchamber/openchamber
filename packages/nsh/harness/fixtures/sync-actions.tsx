import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { SyncActions } from "../../src/ui/sync-actions";
import { syncActionsStates } from "../../src/ui/sync-actions.states";
import { probe } from "../probe";

function SyncFrame(state: (typeof syncActionsStates)[number]) {
  const { id, width, direction, density, props } = state;
  const removing = signal(props.removingRemoteName);
  return (
    <View class="w-80 items-start">
      <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
        <SyncActions
          {...props}
          testID={id}
          density={density}
          defaultMenuOpen={state.defaultMenuOpen}
          removingRemoteName={removing()}
          onSync={(remote) => probe(`${id}:sync:${remote.name}`)()}
          onFetch={(remote) => probe(`${id}:fetch:${remote.name}`)()}
          onPull={(remote) => probe(`${id}:pull:${remote.name}`)()}
          onPublish={probe(`${id}:publish`)}
          onChooseSyncTargets={probe(`${id}:choose`)}
          onRemoveRemote={state.canRemove ? (remote) => {
            probe(`${id}:remove:${remote.name}`)();
            removing.set(remote.name);
          } : undefined}
        />
      </View>
    </View>
  );
}

export function SyncActionsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.locale !== "en") void showLocale("fr");
  const states = syncActionsStates.filter(({ id }) => !host.params.case || id === host.params.case);
  return (
    <View testID="fixture" class="w-[1064px] self-start flex-row flex-wrap items-start gap-x-3 gap-y-7 bg-background p-8 pb-52 text-foreground">
      {states.map((state) => <SyncFrame {...state} />)}
    </View>
  );
}
