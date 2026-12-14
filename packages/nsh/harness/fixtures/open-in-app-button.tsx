import { View, host, platform, signal } from "nsh";

import { showLocale, t } from "../../src/lib/i18n";
import { OpenInAppButton } from "../../src/ui/open-in-app-button";
import { french, nativeButtonClass, resolveOpenInAppButtonFixture } from "../../src/ui/open-in-app-button.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function OpenInAppButtonFixture() {
  const { frames, scene } = resolveOpenInAppButtonFixture(String(host.params.state ?? ""));
  const ready = signal(false);
  const selected = signal(scene.selectedAppId);
  const scanning = signal(scene.isScanning === true);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(french).then(() => ready.set(true));

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ width: 352, height: 360 }}>
      {() => ready() ? frames.map(({ id, width, direction, directory, foreignDisk }) => {
        const menuOpen = signal(scene.menuOpen === true);
        return (
          <View testID={`${id}-frame`} class="items-start" style={{ width, height: 24, direction }}>
            <OpenInAppButton
              testID={id}
              directory={directory}
              buttonClassName={nativeButtonClass}
              foreignDisk={foreignDisk}
              isDesktopLocal={scene.runtime === "local"}
              isDesktopSsh={scene.runtime === "ssh"}
              availableApps={scene.availableApps}
              selectedAppId={selected()}
              isCacheStale={scene.isCacheStale}
              isScanning={scanning()}
              menuOpen={menuOpen()}
              onMenuOpenChange={(next) => menuOpen.set(next)}
              initialize={probe(`initialize:${id}`)}
              openDesktopProjectInApp={async (path, appId, appName) => {
                probe(`open:${appId}:${path}:${appName}`)();
                return !scene.launchFallback;
              }}
              openDesktopPath={async (path, appName) => {
                probe(`fallback:${path}:${appName}`)();
                return true;
              }}
              openDesktopProjectInAppOverSsh={async (path, appId) => {
                probe(`ssh:${appId}:${path}`)();
                return scene.sshFailure
                  ? { opened: false, reason: scene.sshFailure, settings: ["ProxyJump", "ProxyCommand"] }
                  : { opened: true };
              }}
              selectApp={async (appId) => {
                probe(`select:${appId}`)();
                selected.set(appId);
              }}
              loadInstalledApps={async (force) => {
                probe(`scan:${String(force)}`)();
                scanning.set(true);
              }}
              copyTextToClipboard={async (path) => {
                probe(`copy:${path}`)();
                return { ok: !scene.copyFails };
              }}
            />
          </View>
        );
      }) : null}
      {scene.notifications ? <Toaster closeLabel={t("dialog.common.actions.close")} /> : null}
    </View>
  );
}
