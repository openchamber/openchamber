import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { OutboundProxySettings } from "../../src/ui/outbound-proxy-settings";
import {
  failingProxyUrl, initialPendingProxyUrl, outboundProxySettingsColumns, outboundProxySettingsStates, pendingProxyUrl,
} from "../../src/ui/outbound-proxy-settings.states";
import type { OutboundProxySettingsState } from "../../src/ui/outbound-proxy-settings.states";
import { probe } from "../probe";

function ProxyFrame({ state }: { state: OutboundProxySettingsState }) {
  const { id, width, direction, setting, initialSubmitError } = state;
  const saved = signal(setting.saved);
  const draft = signal(setting.draft);
  const saving = signal(setting.saving);
  const save = async (value: string): Promise<boolean> => {
    probe(`${id}:save`)();
    probe(`${id}:value:${value}`)();
    saving.set(true);
    try {
      if (value === pendingProxyUrl || value === initialPendingProxyUrl) return await new Promise<boolean>(() => {});
      if (host.params.write === "reject") throw new Error("Write failed");
      if (value === failingProxyUrl) return false;
      const url = value ? new URL(value).origin : "";
      saved.set(url);
      draft.set(url);
      return true;
    } finally {
      saving.set(false);
    }
  };
  return (
    <View testID={`${id}-frame`} class="@container" style={{ width, direction }}>
      <OutboundProxySettings
        testID={id}
        initialSubmitError={initialSubmitError}
        outboundProxySetting={setting.saved === null && !setting.loadFailed ? undefined : {
          saved: saved(),
          draft: draft(),
          setDraft: (value) => draft.set(value),
          loadFailed: setting.loadFailed,
          saving: saving(),
          save,
        }}
      />
    </View>
  );
}

export function OutboundProxySettingsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = outboundProxySettingsStates.find(({ id }) => id === host.params.state);
  const columns = selected ? [[selected]] : outboundProxySettingsColumns;
  const ready = signal(host.params.locale === "en");
  if (!ready()) void showLocale("de").then(() => ready.set(true));

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? columns.map((column) => (
        <View class="items-start gap-3">
          {column.map((state) => <ProxyFrame state={state} />)}
        </View>
      )) : null}
    </View>
  );
}
