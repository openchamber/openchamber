import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { DesktopConnectionRecovery } from "../../src/ui/desktop-connection-recovery";
import { desktopConnectionRecoveryColumns, desktopConnectionRecoveryStates, desktopRecoveryID } from "../../src/ui/desktop-connection-recovery.states";
import { probe } from "../probe";

function Frame({ state }: { state: (typeof desktopConnectionRecoveryStates)[number] }) {
  const { id, width, height, direction, actions, props, host: presentation } = state;
  const retrying = signal(props.isRetrying);
  const update = signal(props.serverUpdate);
  const has = (action: (typeof actions)[number]) => actions.includes(action);
  const retry = probe(`${id}:retry`);
  const startUpdate = probe(`${id}:update`);

  return (
    <View testID={`${id}-frame`} class="shrink-0" style={{ width, height, direction }}>
      <DesktopConnectionRecovery
        testID={id}
        {...props}
        {...(host.params.withoutPresentation ? {} : presentation)}
        isRetrying={retrying()}
        serverUpdate={update()}
        onRetry={has("retry") ? () => { retry(); retrying.set(true); } : undefined}
        onUpdateServer={has("update") ? () => { startUpdate(); update.set({ kind: "updating" }); } : undefined}
        onUseLocal={has("local") ? probe(`${id}:local`) : undefined}
        onUseRemote={has("remote") ? probe(`${id}:remote`) : undefined}
      />
    </View>
  );
}

export function DesktopConnectionRecoveryFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const selected = host.params.case;
  const translated = selected === desktopRecoveryID("rtl");
  if (translated) void showLocale("ar");
  const columns = desktopConnectionRecoveryColumns
    .map((column) => column.filter(({ id }) => selected === undefined || selected === id))
    .filter((column) => column.length > 0);
  return () => (!translated || locale() === "ar") ? (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {columns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <Frame state={state} />)}
        </View>
      ))}
    </View>
  ) : null;
}
