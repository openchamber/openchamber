import { View } from "nsh";

import { DefaultsSettings, SessionContextSettings } from "../../src/ui/defaults-settings";
import { DEFAULTS_SETTINGS_CHATS_ROOT, DEFAULTS_SETTINGS_ID, DEFAULTS_SETTINGS_WIDTH, SESSION_CONTEXT_SETTINGS_ID } from "../../src/ui/defaults-settings.states";

export function DefaultsSettingsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View testID={`${DEFAULTS_SETTINGS_ID}-frame`} style={{ width: DEFAULTS_SETTINGS_WIDTH }}>
        <DefaultsSettings testID={DEFAULTS_SETTINGS_ID} chatsRoot={DEFAULTS_SETTINGS_CHATS_ROOT} callableProviderIds={[]} />
      </View>
      <View testID={`${SESSION_CONTEXT_SETTINGS_ID}-frame`} style={{ width: DEFAULTS_SETTINGS_WIDTH }}>
        <View testID={SESSION_CONTEXT_SETTINGS_ID}>
          <SessionContextSettings />
        </View>
      </View>
    </View>
  );
}
