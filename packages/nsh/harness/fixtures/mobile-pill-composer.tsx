import { host, Text, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { MobilePillComposer } from "../../src/ui/mobile-pill-composer";
import { MOBILE_PILL_CLASSES, MOBILE_PILL_PARAMS, mobilePillComposerStates } from "../../src/ui/mobile-pill-composer.states";
import { probe } from "../probe";

export function MobilePillComposerFixture() {
  useConfigStore.setState({ dictationEnabled: true });
  const followUp = host.params[MOBILE_PILL_PARAMS.followUp] === "steer" ? "steer" : "queue";
  const offline = host.params[MOBILE_PILL_PARAMS.offline] === "true";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {mobilePillComposerStates.map(({ id, width, direction, message, sessionId, newSessionDraftOpen, canAbort, canQueueFollowUp, rows }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <MobilePillComposer
            testID={id}
            message={message}
            sessionId={sessionId}
            newSessionDraftOpen={newSessionDraftOpen}
            hasContent={message.trim().length > 0}
            isVSCode={false}
            canAbort={canAbort}
            canQueueFollowUp={canQueueFollowUp ?? canAbort}
            {...MOBILE_PILL_CLASSES.nsh}
            topRow={rows ? <View testID={`${id}-top-row`} class="h-8 justify-center px-4"><Text class="text-[12px] leading-[17px] text-muted-foreground">Goal: ship the fix</Text></View> : undefined}
            bottomRow={rows ? <View testID={`${id}-bottom-row`} class="h-6" /> : undefined}
            onExpand={probe(`${id}:expand`)}
            onPrimaryAction={probe(`${id}:primary`)}
            onPickLocalFiles={probe(`${id}:files`)}
            onOpenGitHubPicker={probe(`${id}:github`)}
            onOpenAttachSheet={probe(`${id}:sheet`)}
            onStartDictation={probe(`${id}:dictation`)}
            onAbort={probe(`${id}:abort`)}
            offline={offline}
            followUpBehavior={followUp}
            dictationSupported
          />
        </View>
      ))}
    </View>
  );
}
