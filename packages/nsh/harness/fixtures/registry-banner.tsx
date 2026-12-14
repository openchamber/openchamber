import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { RegistryBanner } from "../../src/ui/registry-banner";
import { registryBannerColumns, registryBannerInfo, registryBannerLocale } from "../../src/ui/registry-banner.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function RegistryBannerFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(registryBannerLocale).then(ready.set);
  const result = host.params.result;
  const updateToLatest = (entryId: string): Promise<{ ok: boolean }> => {
    probe(`update:${entryId}`)();
    if (result === "success" || result === "failure") return Promise.resolve({ ok: result === "success" });
    return new Promise(() => undefined);
  };

  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? registryBannerColumns.map((column) => (
        <View class="items-start gap-3">
          {column.map(({ id, width, direction }) => (
            <View testID={`${id}-frame`} style={{ width, direction }}>
              <RegistryBanner
                testID={id}
                entryId={`${id}-entry`}
                registryKey={id}
                registryInfo={registryBannerInfo}
                updateToLatest={updateToLatest}
              />
            </View>
          ))}
        </View>
      )) : null}
      {result ? <Toaster /> : null}
    </View>
  );
}
