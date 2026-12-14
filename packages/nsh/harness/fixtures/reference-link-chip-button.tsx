import { signal, View } from "nsh";

import { ReferenceLinkChipButton } from "../../src/ui/reference-link-chip-button";
import { fixtureDirectory, referenceLinkChipButtonStates } from "../../src/ui/reference-link-chip-button.states";
import { probe } from "../probe";

export function ReferenceLinkChipButtonFixture() {
  const opened = signal(false);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {referenceLinkChipButtonStates.map(({ id, width, direction, props, disabled, external }, index) => (
        <View
          testID={`${id}-frame`}
          class="h-5 flex-row items-center"
          style={{ width, direction }}
          disabled={disabled}
          focusable={false}
          onPress={index === 0 ? probe("parent") : undefined}
        >
          <ReferenceLinkChipButton
            testID={id}
            {...props}
            effectiveDirectory={fixtureDirectory}
            openTrackerItem={external ? undefined : (url, directory, event) => {
              const { metaKey, ctrlKey, shiftKey, altKey } = event;
              probe(`${id}:${url}:${directory}:${Number(metaKey)}${Number(ctrlKey)}${Number(shiftKey)}${Number(altKey)}`)();
              if (index === 0 && url === props.url && directory === fixtureDirectory) opened.set(true);
            }}
          />
        </View>
      ))}
      {opened() ? <View testID="reference-link-chip-button-opened" class="size-[1px]" /> : null}
    </View>
  );
}
