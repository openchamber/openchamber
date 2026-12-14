import { signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { OpenSubtaskButton } from "../../src/ui/open-subtask-button";
import { openSubtaskButtonLocale, openSubtaskButtonStates } from "../../src/ui/open-subtask-button.states";
import { probe } from "../probe";

export function OpenSubtaskButtonFixture() {
  void showLocale(openSubtaskButtonLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-12 text-foreground">
      {openSubtaskButtonStates.map(({ id, width, direction, agent, agentLabel, route }) => {
        const opened = signal(false);
        const openSubtask = route === "none" ? undefined : (sessionId: string, label: string, isMobile: boolean) => {
          probe(`open:${sessionId}:${label}:${isMobile}`)();
          opened.set(true);
        };
        return (
          <View
            testID={`${id}-frame`}
            class="relative h-9 flex-row items-center"
            style={{ width, direction }}
            focusable={false}
            onPressDown={probe(`row-down:${id}`)}
            onPress={probe(`row-press:${id}`)}
          >
            <OpenSubtaskButton
              testID={id}
              sessionId={id}
              agent={agent}
              agentLabel={agentLabel}
              isMobile={route === "mobile"}
              openSubtask={openSubtask}
            />
            {opened() ? <View testID={`${id}-opened`} class="pointer-events-none absolute start-0 bottom-0 size-px" /> : null}
          </View>
        );
      })}
    </View>
  );
}
