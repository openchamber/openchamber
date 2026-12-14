import { batch, Clipboard, host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ExternalOpenCodePluginBanner } from "../../src/ui/external-open-code-plugin-banner";
import type { ExternalOpenCodePluginBannerState } from "../../src/ui/external-open-code-plugin-banner.states";
import { BANNER_FIXTURE_WIDTH, externalOpenCodePluginBannerStates, GLOBAL_CONFIG_PATH } from "../../src/ui/external-open-code-plugin-banner.states";
import { probe } from "../probe";

function BannerCase({ state }: { state: ExternalOpenCodePluginBannerState }) {
  const { id, width, direction, props } = state;
  const status = signal(props.status);
  const justAddedPath = signal(props.justAddedPath);
  const add = probe(`${id}:add`);
  const remove = probe(`${id}:remove`);
  return (
    <View testID={`${id}-frame`} class="shrink-0" style={{ width, direction }}>
      <ExternalOpenCodePluginBanner
        testID={id}
        {...props}
        status={status()}
        justAddedPath={justAddedPath()}
        copyPath={async () => {
          const path = status()?.pluginPath;
          if (path && await Clipboard.writeText(path) !== "failed") probe(`${id}:copy:${path}`)();
        }}
        addToGlobalConfig={() => {
          add();
          const previous = status();
          if (!previous) return;
          batch(() => {
            justAddedPath.set(GLOBAL_CONFIG_PATH);
            status.set({ ...previous, inGlobalConfig: true });
          });
        }}
        removeFromGlobalConfig={() => {
          remove();
          const previous = status();
          if (!previous) return;
          batch(() => {
            justAddedPath.set(null);
            status.set({ ...previous, inGlobalConfig: false });
          });
        }}
      />
    </View>
  );
}

export function ExternalOpenCodePluginBannerFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale("ar").then((loaded) => ready.set(loaded));
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap items-start content-start gap-3 bg-background p-4 text-foreground antialiased" style={{ width: BANNER_FIXTURE_WIDTH, direction: "ltr" }}>
      {ready() ? externalOpenCodePluginBannerStates.map((state) => <BannerCase state={state} />) : null}
    </View>
  );
}
