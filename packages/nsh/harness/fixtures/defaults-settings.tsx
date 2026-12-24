import { cleanup, View } from "nsh";

import { DefaultsSettings, SessionContextSettings } from "../../src/ui/defaults-settings";
import { DEFAULTS_SETTINGS_CHATS_ROOT, DEFAULTS_SETTINGS_ID, DEFAULTS_SETTINGS_WIDTH, SESSION_CONTEXT_SETTINGS_ID, defaultsSettingsSaved } from "../../src/ui/defaults-settings.states";

export function DefaultsSettingsFixture() {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.split("?")[0]?.endsWith("/api/config/settings") && (!init?.method || init.method === "GET")) {
      return new Response(JSON.stringify(defaultsSettingsSaved), { headers: { "content-type": "application/json" } });
    }
    return originalFetch(input, init);
  };
  cleanup(() => { globalThis.fetch = originalFetch; });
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
