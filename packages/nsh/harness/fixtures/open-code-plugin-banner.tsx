import { host, platform, signal, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { OpenCodePluginBanner } from "../../src/ui/open-code-plugin-banner";
import type { OpenCodePluginBannerProps } from "../../src/ui/open-code-plugin-banner";
import {
  openCodePluginBannerColumns,
  pluginBannerLocale,
  pluginConfigError,
  pluginConfigPath,
} from "../../src/ui/open-code-plugin-banner.states";
import type { OpenCodePluginBannerState } from "../../src/ui/open-code-plugin-banner.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function BannerFrame({ state }: { state: OpenCodePluginBannerState }) {
  const { id, width, direction, response, props } = state;
  const added = signal<string | null>(null);
  const notice = (): OpenCodePluginBannerProps["notice"] | null => {
    const path = added();
    return path === null ? props.notice : { kind: "added", path };
  };
  const write: NonNullable<OpenCodePluginBannerProps["addGuestPluginToGlobalConfig"]> = async (guest) => {
    probe(`${id}:write:${guest.id}`)();
    if (response === "pending") return new Promise(() => undefined);
    if (response === "invalid-config") return { ok: false, reason: pluginConfigError };
    if (response === "failed") return { ok: false, reason: null };
    return { ok: true, path: pluginConfigPath };
  };

  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <If when={notice()}>
        {(current) => (
          <OpenCodePluginBanner
            testID={added() === null ? id : `${id}-success`}
            guest={props.guest}
            notice={current()}
            busy={props.busy}
            addGuestPluginToGlobalConfig={write}
            loadGuestCatalog={async () => probe(`${id}:refresh`)()}
            onAdded={(path) => {
              probe(`${id}:added:${path}`)();
              added.set(path);
            }}
          />
        )}
      </If>
    </View>
  );
}

export function OpenCodePluginBannerFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(pluginBannerLocale);
  return (
    <If when={locale() === pluginBannerLocale}>
      <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
        {openCodePluginBannerColumns.map((column) => (
          <View class="items-start gap-3">
            {column.map((state) => <BannerFrame state={state} />)}
          </View>
        ))}
        <Toaster closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": "open-code-plugin-banner-error" }} />
      </View>
    </If>
  );
}
