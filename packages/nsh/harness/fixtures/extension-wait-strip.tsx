import { host, platform, View } from "nsh";

import { takeExtensionWaits, restoreExtensionWaits, useExtensionWaitsStore } from "@/sync/extension-waits";
import { locale, showLocale, t } from "../../src/lib/i18n";
import { ExtensionWaitStrip } from "../../src/ui/extension-wait-strip";
import { extensionWaitStripLocale, extensionWaitStripStates, fixtureWaits } from "../../src/ui/extension-wait-strip.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

export function ExtensionWaitStripFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  useExtensionWaitsStore.setState({ bySession: fixtureWaits(Date.now()) });
  void showLocale(extensionWaitStripLocale);

  const stop = async (sessionId: string, waitId?: string) => {
    probe(`stop:${sessionId}`)();
    const previous = takeExtensionWaits(sessionId, waitId);
    if (sessionId !== "extension") return;
    if (previous) restoreExtensionWaits(previous);
    throw new Error("Fixture stop failed");
  };

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <If when={locale() === extensionWaitStripLocale}>
        {extensionWaitStripStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <ExtensionWaitStrip testID={id} {...props} stopExtensionWaits={stop} />
          </View>
        ))}
        <Toaster
          closeLabel={t("dialog.common.actions.close")}
          testIDs={{ "toast-1": "extension-wait-strip-stop-error" }}
        />
      </If>
    </View>
  );
}
