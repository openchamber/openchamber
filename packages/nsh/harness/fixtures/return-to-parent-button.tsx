import { cleanup, host, keymap, signal, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import french from "../../src/lib/i18n/catalogs/fr.json";
import { Button } from "../../src/ui/button";
import { ReturnToParentButton } from "../../src/ui/return-to-parent-button";
import { returnToParentButtonFrameHeight, returnToParentButtonStates } from "../../src/ui/return-to-parent-button.states";
import { probe } from "../probe";

function Frame(state: (typeof returnToParentButtonStates)[number]) {
  const { id, width, direction, props } = state;
  const sessionId = signal(props.sessionId);
  const hidden = signal(props.hidden);
  const lifecycle = host.params.case === "return-to-parent-button-lifecycle";
  let back: (() => void) | null = null;
  let unbind: (() => void) | undefined;
  const register = (handler: (() => void) | null) => {
    back = handler;
    probe(`${id}:back:${handler ? "registered" : "cleared"}`)();
  };
  const release = () => {
    unbind?.();
    unbind = undefined;
  };
  cleanup(release);

  return (
    <View
      testID={`${id}-frame`}
      class="relative shrink-0"
      style={{ width, height: returnToParentButtonFrameHeight, direction }}
      onFocusIn={() => {
        release();
        unbind = keymap.bind("f2", () => back?.(), { forFocus: true });
        probe(`${id}:focus`)();
      }}
      onFocusOut={release}
    >
      <ReturnToParentButton
        {...props}
        testID={id}
        sessionId={sessionId()}
        hidden={hidden()}
        parentSession={sessionId() === props.sessionId ? props.parentSession : undefined}
        openSession={(destination, directory) => {
          probe(`${id}:openSession`)();
          probe(`${id}:destination:${destination}:${directory}`)();
          sessionId.set(destination);
        }}
        registerParentSessionBack={register}
      />
      {lifecycle ? (
        <View class="absolute bottom-0 end-3 flex-row gap-2">
          <Button testID={`${id}-toggle`} size="xs" label="Toggle return control" onPress={() => hidden.set(!hidden())} />
          <Button testID={`${id}-back`} size="xs" label="Host back" onPress={() => back?.()} />
        </View>
      ) : null}
    </View>
  );
}

export function ReturnToParentButtonFixture() {
  addTranslations({ fr: french });
  setLocale("fr");
  cleanup(() => setLocale("en"));
  const states = host.params.case === "return-to-parent-button-lifecycle"
    ? returnToParentButtonStates.filter(({ id }) => id === "return-to-parent-button-base")
    : returnToParentButtonStates;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {states.map((state) => <Frame {...state} />)}
    </View>
  );
}
