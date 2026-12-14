import { host, platform, View } from "nsh";

import { direction, label, locale, showLocale, t } from "../../src/lib/i18n";
import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { Button } from "../../src/ui/button";
import { ProviderPageActions } from "../../src/ui/provider-page-actions";
import type { ProviderRemoval } from "../../src/ui/provider-page-actions";
import { providerMachine, providerPageActionsStates } from "../../src/ui/provider-page-actions.states";
import type { ProviderPageActionsState } from "../../src/ui/provider-page-actions.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function removalFor({ id, result }: ProviderPageActionsState): ProviderRemoval {
  return {
    nodeIdOfLocation: (directory) => directory.startsWith(`/nodes/${providerMachine}`) ? providerMachine : null,
    checkMachineProviderRemoval: async (_, __, failure) => {
      probe(`${id}:check`)();
      if (result === "failure") throw new Error(failure);
      if (host.params.switchOnCheck === "true") switchRuntimeEndpoint({ apiBaseUrl: "", runtimeKey: "fixture-other-runtime" });
    },
    removeLocalProviderCredentials: async () => probe(`${id}:credentials`)(),
    removeProviderFromConfig: async () => {
      probe(`${id}:remove`)();
      if (result === "pending") return new Promise<boolean>(() => {});
      return result !== "missing";
    },
    removeProviderLogo: async () => {
      probe(`${id}:logo`)();
      if (result === "cleanup-failure") throw new Error("Fixture logo removal failed");
    },
    clearMachineProviderIcon: async () => probe(`${id}:icon`)(),
    clearLocalProviderAppearance: async () => probe(`${id}:appearance`)(),
  };
}

export function ProviderPageActionsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground" style={{ direction: direction() }}>
      {providerPageActionsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ProviderPageActions
            {...state.props}
            testID={state.id}
            onEdit={state.edit ? probe(`${state.id}:edit`) : null}
            onDisable={state.disable ? probe(`${state.id}:disable`) : null}
            toggleLockReason={state.locked ? t("settings.providers.enterpriseMode") : undefined}
            providerRemoval={removalFor(state)}
            onRemoveSettled={(removed) => probe(`${state.id}:settled:${removed}`)()}
          />
        </View>
      ))}
      <Button
        testID={locale() === "ar" ? "provider-page-actions-translated" : "provider-page-actions-translate"}
        label={label("ar")}
        size="xs"
        variant="outline"
        onPress={() => void showLocale("ar")}
      />
      <Toaster closeLabel={t("dialog.common.actions.close")} />
    </View>
  );
}
