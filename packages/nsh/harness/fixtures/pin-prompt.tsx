import { host, platform, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { PinPrompt } from "../../src/ui/pin-prompt";
import { pinPromptLocale, pinPromptPage, pinPromptStates, sharingOffMessage } from "../../src/ui/pin-prompt.states";
import { probe } from "../probe";

export function PinPromptFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const ready = signal(false);
  void showLocale(pinPromptLocale).then((loaded) => ready.set(loaded));
  const sharingOff = new Error(sharingOffMessage);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {ready() ? pinPromptStates.map((state) => {
        const { id, width, direction, outcome, props } = state;
        return (
          <View
            testID={`${id}-frame`}
            class={props.centered ? "text-[14px] leading-[20px]" : "text-[12px] leading-[16px]"}
            style={{ width, direction }}
          >
            <PinPrompt
              testID={id}
              {...props}
              openReceivedPage={(receivedId, pin) => {
                probe(`${id}:open:${receivedId === props.receivedId && pin === "123456"}`)();
                if (outcome === "pending") return new Promise(() => {});
                if (outcome === "sharing-off") return Promise.reject(sharingOff);
                if (outcome === "failed") return Promise.reject(new Error("Fixture request failed"));
                return Promise.resolve(pinPromptPage(state));
              }}
              isSharingTurnedOff={(error) => error === sharingOff}
              onPage={(page) => probe(`${id}:page:${JSON.stringify(page)}`)()}
              onFailure={(error) => probe(`${id}:failure:${error === sharingOff}:${error.message}`)()}
            />
          </View>
        );
      }) : null}
    </View>
  );
}
