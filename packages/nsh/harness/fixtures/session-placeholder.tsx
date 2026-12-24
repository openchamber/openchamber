import { signal, Text, View } from "nsh";
import { t as nativeText } from "nsh/i18n";

import type { SpaceAction } from "@/lib/spaces/spaces-store";

import { translate } from "../../src/lib/i18n";
import { resolveSessionPlaceholder } from "../../src/ui/session-placeholder";
import { placeholderInput, sessionPlaceholderStates, stoppedSpace } from "../../src/ui/session-placeholder.states";
import type { SessionPlaceholderState } from "../../src/ui/session-placeholder.states";
import { loadEngineLocale } from "../engine-locale";
import { probe } from "../probe";

function PlaceholderCase({ state }: { state: SessionPlaceholderState }) {
  const id = `session-placeholder-${state.id}`;
  const request = signal("");
  return (
    <View testID={`${id}-frame`} style={{ width: state.width ?? 288, height: 200, direction: state.rtl ? "rtl" : "ltr" }}>
      {() => resolveSessionPlaceholder({
        ...placeholderInput,
        ...state.values,
        testID: id,
        t: state.rtl ? (key, params) => {
          switch (key) {
            case "chat.container.sessionLoadError.title":
            case "chat.container.sessionLoadError.authDescription":
            case "sessionAuth.expired.loginAction":
              return nativeText(key, { locale: "he" });
            default:
              return translate(key, params);
          }
        } : undefined,
        retrySessionLoad: () => {
          probe(`${state.id}:retry`)();
          request.set("Retry requested");
        },
        markReauthenticating: () => {
          probe(`${state.id}:reauthenticating`)();
          request.set("Reauthentication requested");
        },
        space: state.branch === "space" ? {
          spaceId: stoppedSpace.id,
          entry: stoppedSpace,
          spaceMenuActions: ["start"],
          runSpaceAction: async (space: string, action: SpaceAction) => {
            probe(`${space}:${action}`)();
            request.set("Space start requested");
          },
        } : undefined,
      })}
      {request() ? <Text testID={`${id}-result`} class="absolute bottom-0 start-0">{request()}</Text> : null}
    </View>
  );
}

export function SessionPlaceholderFixture() {
  void loadEngineLocale("he");
  return (
    <View testID="fixture" class="w-[1232px] self-start flex-row flex-wrap items-start gap-3 bg-background p-4">
      {sessionPlaceholderStates.map((state) => <PlaceholderCase state={state} />)}
    </View>
  );
}
