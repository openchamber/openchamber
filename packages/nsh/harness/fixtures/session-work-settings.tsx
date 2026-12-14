import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { SessionWorkSettings } from "../../src/ui/session-work-settings";
import { sessionWorkSettingsState } from "../../src/ui/session-work-settings.states";
import { probe } from "../probe";

export function SessionWorkSettingsFixture() {
  const state = sessionWorkSettingsState(String(host.params.state ?? ""));
  const { id, width, direction, access } = state;
  const work = signal(state.workEnabled);
  const hint = signal(state.doneHintEnabled);
  const days = signal(state.autoDoneDays);
  const chats = signal(state.showChatsSection);
  const subagents = signal(state.showSubagentSessions);

  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  if (locale() !== state.locale) void showLocale(state.locale);

  const update = <T extends boolean | number>(name: string, set: (value: T) => void) => (value: T) => {
    probe(`${id}:${name}:${value}`)();
    set(value);
  };

  return (
    <View testID="fixture" class="self-start items-start bg-background p-4 text-foreground">
      {locale() === state.locale ? (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionWorkSettings
            testID={id}
            preferences={{
              sessionWorkEnabled: work(),
              sessionDoneHintEnabled: hint(),
              sessionWorkAutoDoneDays: days(),
              setSessionWorkEnabled: update("work", work.set),
              setSessionDoneHintEnabled: update("hint", hint.set),
              setSessionWorkAutoDoneDays: update("days", days.set),
            }}
            vscodeRuntime={state.vscodeRuntime || undefined}
            jevAvailable={access === "ready" || undefined}
            jevAccessNoteProps={access === "missing" || access === "enterprise" ? {
              available: true,
              enterpriseMode: access === "enterprise",
              openClassificationProviders: probe(`${id}:classification-providers`),
            } : undefined}
            showChatsSection={chats()}
            setShowChatsSection={update("chats", chats.set)}
            showSubagentSessions={id === "session-work-settings-ready" && subagents() ? undefined : subagents()}
            setShowSubagentSessions={update("subagents", subagents.set)}
            autoDoneDayOptions={id === "session-work-settings-base" ? [30, 7, 0, 3, 14, 7] : undefined}
            resetAutoDoneCooldown={probe(`${id}:reset-cooldown`)}
          />
        </View>
      ) : null}
    </View>
  );
}
