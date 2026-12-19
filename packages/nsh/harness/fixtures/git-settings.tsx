import "../../src/host/install";
import { cleanup, host, platform, signal, View } from "nsh";

import { getSettingsSaveState, invalidateSettingsCache, subscribeToSettingsSaveState, updateDesktopSettings } from "@/lib/persistence";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { GitSettings } from "../../src/ui/git-settings";
import { gitSettingsCases, gitSettingsFrames } from "../../src/ui/git-settings.states";
import type { GitSettingsState } from "../../src/ui/git-settings.states";
import { stubGitSettingsRequests } from "../../units/git-settings/fixture-settings";
import { probe } from "../probe";

function GitSettingsFrames({ frames }: { frames: readonly GitSettingsState[] }) {
  const state = frames[0];
  const ready = signal(false);
  const gitignored = signal(state.initial.filesViewShowGitignored ?? false);
  const setGitmoji = useConfigStore.getState().setSettingsGitmojiEnabled;
  const setMode = useUIStore.getState().setGitChangesViewMode;
  const stopRequests = stubGitSettingsRequests(state, (event) => probe(event)());
  const stopSaveState = subscribeToSettingsSaveState(() => probe(`save:${getSettingsSaveState()}`)());

  invalidateSettingsCache();
  useConfigStore.setState({
    settingsGitmojiEnabled: state.initial.gitmojiEnabled ?? false,
    setSettingsGitmojiEnabled: (checked) => {
      probe(`gitmoji:${checked}`)();
      setGitmoji(checked);
    },
  });
  useUIStore.setState({
    gitChangesViewMode: state.initial.gitChangesViewMode ?? "flat",
    setGitChangesViewMode: (mode) => {
      probe(`mode:${mode}`)();
      setMode(mode);
    },
  });
  let active = true;
  void Promise.resolve().then(async () => {
    if (state.locale !== "en") await showLocale(state.locale);
    if (!active) return;
    if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
    ready.set(true);
  });
  cleanup(() => {
    active = false;
    stopSaveState();
    stopRequests();
    useConfigStore.setState({ setSettingsGitmojiEnabled: setGitmoji });
    useUIStore.setState({ setGitChangesViewMode: setMode });
  });

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {frames.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          {ready() ? (
            <GitSettings
              testID={id}
              showGitignored={gitignored()}
              setFilesViewShowGitignored={(checked) => {
                probe(`gitignored:${checked}`)();
                gitignored.set(checked);
                void updateDesktopSettings({ filesViewShowGitignored: checked });
              }}
            />
          ) : null}
        </View>
      ))}
    </View>
  );
}

export function GitSettingsFixture() {
  return <GitSettingsFrames frames={gitSettingsFrames} />;
}

export const gitSettingsFixtures = gitSettingsCases.map((state) => [
  state.id,
  () => <GitSettingsFrames frames={[state]} />,
] as const);
