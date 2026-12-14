import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { SessionCostSettings } from "../../src/ui/session-cost-settings";
import type { SessionCostSettingsProps } from "../../src/ui/session-cost-settings";
import { sessionCostSettingsState, sessionCostSettingsStates } from "../../src/ui/session-cost-settings.states";
import { probe } from "../probe";

export function SessionCostSettingsFixture() {
  const state = sessionCostSettingsState(String(host.params.state ?? host.params.unit ?? ""));
  const settings = signal(state.settings);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (state.locale !== "en") void showLocale(state.locale);

  const save: NonNullable<SessionCostSettingsProps["saveSessionCostSettings"]> = (changes) => {
    const current = settings();
    if (current) settings.set({ ...current, ...changes });
    probe("save")();
    if (changes.sessionCostAlertsEnabled !== undefined) {
      probe(`enabled:${changes.sessionCostAlertsEnabled}`)();
    }
    if (changes.sessionCostWarnThreshold !== undefined && changes.sessionCostCriticalThreshold !== undefined) {
      probe(`pair:${changes.sessionCostWarnThreshold}:${changes.sessionCostCriticalThreshold}`)();
    }
  };

  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground antialiased">
      {locale() === state.locale ? (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <SessionCostSettings
            testID={state.id}
            sessionCostSettings={settings()}
            saveSessionCostSettings={save}
            isMobile={state.isMobile}
          />
        </View>
      ) : null}
    </View>
  );
}

export const sessionCostSettingsFixtures = sessionCostSettingsStates.map(({ id }) => [id, SessionCostSettingsFixture] as const);
