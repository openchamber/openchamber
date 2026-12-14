import { host, platform, signal, View } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { LocalSetupScreen } from "../../src/ui/local-setup-screen";
import { DEMO_SELECTED_PATH, localSetupScreenState } from "../../src/ui/local-setup-screen.states";
import { probe } from "../probe";

export function LocalSetupScreenFixture() {
  const state = localSetupScreenState(String(host.params.state ?? host.params.case ?? host.params.unit ?? ""));
  const { id, width, height, direction, initial } = state;
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then((ok) => ready.set(ok));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  const record = (action: string) => probe(`${id}:${action}`);
  let checks = 0;
  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      {ready() ? (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <LocalSetupScreen
            testID={id}
            {...state.props}
            onBack={record("back")}
            onCliAvailable={record("continue")}
            onSwitchToRemote={state.noRemoteAction ? undefined : record("remote")}
            onOpenDocs={(url) => record(`docs:${url}`)()}
            loadBinaryPath={async () => state.savedPath}
            requestFileAccess={async () => {
              record("browse")();
              return state.pickerCancelled ? { success: false } : { success: true, path: DEMO_SELECTED_PATH };
            }}
            saveBinaryPath={async (path) => record(`save:${path}`)()}
            restartDesktopApp={async () => record("restart")()}
            reloadConfiguration={async () => record("reload")()}
            checkCliAvailability={async () => {
              record("check")();
              checks += 1;
              if (state.check === "retry") return checks > 1;
              if (state.check === "pending") return new Promise<boolean>(() => undefined);
              if (state.check === "offline") throw new Error();
              return state.check === "ready";
            }}
            copyTextToClipboard={async (text) => {
              record(`copy:${text}`)();
              return !state.copyFailure;
            }}
            status={initial ? {
              copied: initial === "copied" || undefined,
              checking: initial === "checking" || undefined,
              applying: initial === "applying" || undefined,
              showHint: initial === "hint" || undefined,
              error: initial === "error" ? t("onboarding.localSetup.errors.cliNotReady") : undefined,
            } : undefined}
          />
        </View>
      ) : null}
    </View>
  );
}
