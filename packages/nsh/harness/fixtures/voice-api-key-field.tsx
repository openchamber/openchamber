import { cleanup, host, platform, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { Toaster } from "../../src/ui/sonner";
import { VoiceApiKeyField } from "../../src/ui/voice-api-key-field";
import {
  voiceApiKeyFieldErrorID,
  voiceApiKeyFieldFixtureStore,
  voiceApiKeyFieldLocale,
  voiceApiKeyFieldStates,
} from "../../src/ui/voice-api-key-field.states";
import { probe } from "../probe";

export function VoiceApiKeyFieldFixture() {
  cleanup(voiceApiKeyFieldFixtureStore(useConfigStore, (id, operation) => probe(`${id}:${operation}`)()));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(voiceApiKeyFieldLocale);
  return (
    <If when={locale() === voiceApiKeyFieldLocale}>
      <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
        {voiceApiKeyFieldStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <VoiceApiKeyField testID={id} {...props} onSaved={probe(`${id}:onSaved`)} />
          </View>
        ))}
        <Toaster rtl closeLabel={t("dialog.common.actions.close")} testIDs={{ "toast-1": voiceApiKeyFieldErrorID }} />
      </View>
    </If>
  );
}
