import { host, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { IsolatedSpacesSettings } from "../../src/ui/isolated-spaces-settings";
import { failedStop, isolatedSpacesSettingsStates, runningSpaces, unfiledSpace } from "../../src/ui/isolated-spaces-settings.states";
import { probe } from "../probe";

export function IsolatedSpacesSettingsFixture() {
  const state = isolatedSpacesSettingsStates.find(({ id }) => id === host.params.state) ?? isolatedSpacesSettingsStates[0];
  const { id, width, direction, options } = state;
  const enabled = signal(options.enabled ?? false);
  const unfiled = options.unfiled ? [unfiledSpace, { ...unfiledSpace, id: "000000000013", name: "Gone", state: "missing" as const }] : [];
  return (
    <View testID="fixture" class="items-start bg-background p-4 text-foreground">
      <View testID={id} style={{ width, direction }} class="flex-col">
        <IsolatedSpacesSettings
          testID={id}
          isMobile={options.mobile}
          enabled={enabled()}
          setIsolatedSpacesEnabled={enabled.set}
          spacesWithoutProject={unfiled}
          formatSpaceFailure={() => t("spaces.failure.busy")}
          formatSwitchError={() => t("spaces.failure.busy")}
          readSpacesSwitch={async () => {
            probe(`${id}:read`)();
            if (!enabled()) return { enabled: false };
            if (options.unknown === "error") throw new Error("Host unavailable");
            if (options.unknown === "unread") return { enabled: true, spaces: null, failure: { code: "unread", message: "Host unavailable" } };
            return { enabled: true, spaces: runningSpaces(options.running ?? 0) };
          }}
          setSpacesSwitch={async (next) => {
            probe(`${id}:switch:${next}`)();
            if (options.write === "pending") return new Promise(() => undefined);
            if (options.write === "fail") throw new Error("A command is running.");
            return { enabled: next, stopped: [], stillRunning: options.write === "partial" ? [failedStop] : [] };
          }}
          readSpaceIdleStop={async () => {
            if (options.idleRead === "pending") return new Promise(() => undefined);
            if (options.idleRead === "fail") throw new Error("Host unavailable");
            return { enabled: options.idleEnabled ?? false, hours: options.hours ?? 4 };
          }}
          setSpaceIdleStop={async (next) => {
            probe(`${id}:idle:${next.enabled}:${next.hours}`)();
            if (options.idleWrite === "fail") throw new Error("Host unavailable");
            return next;
          }}
          reportSettingsSaveState={(stage) => probe(`${id}:save:${stage}`)()}
          forgetForSwitchOff={probe(`${id}:forget`)}
          resetSpaceModelAccess={probe(`${id}:reset-access`)}
          refreshSpacesJourney={async () => probe(`${id}:refresh`)()}
        />
      </View>
    </View>
  );
}
