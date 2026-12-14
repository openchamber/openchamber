import { host, signal, View } from "nsh";

import { AboutSettings } from "../../src/ui/about-settings";
import { aboutSettingsState, codeVersion } from "../../src/ui/about-settings.states";
import { probe } from "../probe";

export function AboutSettingsFixture() {
  const state = aboutSettingsState(String(host.params.state ?? ""));
  const saved = signal(state.channel);
  const checking = signal(state.checking ?? false);
  return () => (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground" style={{ direction: state.direction }}>
      <View testID={`${state.id}-frame`} style={{ width: state.width }}>
        <AboutSettings
          testID={state.id}
          isMobile={state.mobile}
          nativePlatform={state.nativePlatform}
          isDesktopRemote={state.id.endsWith("-remote")}
          openChamberVersion={state.installed}
          desktopAppVersion={state.id.endsWith("-remote") ? "1.7.0" : null}
          initialUpdateDialogOpen={state.initialDialog}
          update={{ info: state.info ?? null, checking: checking(), available: state.info?.available ?? false, error: state.error ?? null, check: () => { probe("check")(); checking.set(true); } }}
          connectedServerUpdate={{ info: state.serverInfo ?? null, available: state.serverInfo?.available ?? false, checking: false, error: null, check: probe("check-server") }}
          dialog={{ runtimeType: state.runtime, onDownload: probe("download"), onRestart: probe("restart"), onWebUpdate: probe("update-web") }}
          updateChannel={saved()}
          saveUpdateChannel={async (next) => { probe(`channel:${next}`)(); saved.set(next); return true; }}
          onOpenExternal={(url) => probe(`external:${url}`)()}
          onCopyCommand={async (value) => { probe(`copy:${value}`)(); return true; }}
          openCode={{
            status: { currentVersion: codeVersion, availableVersion: state.codeAvailable ?? null, latestVersionLookupFailed: false, supported: !state.codeUnsupported },
            phase: state.codePhase ?? { kind: "idle" },
            refresh: probe("refresh-code"), upgrade: probe("upgrade-code"), reload: async () => probe("reload-code")(),
          }}
        />
      </View>
    </View>
  );
}
