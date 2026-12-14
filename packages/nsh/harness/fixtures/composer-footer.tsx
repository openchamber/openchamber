import { View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { ComposerFooter } from "../../src/ui/composer-footer";
import { composerFooterClasses, composerFooterStates } from "../../src/ui/composer-footer.states";
import { probe } from "../probe";

export function ComposerFooterFixture() {
  useConfigStore.setState({ dictationEnabled: false });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {composerFooterStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ComposerFooter
            testID={state.id}
            {...(state.isMobile ? composerFooterClasses.mobile : composerFooterClasses.desktop)}
            isMobile={state.isMobile}
            isVSCode={false}
            sessionId="ses-1"
            newSessionDraftOpen={false}
            messageLength={state.hasContent ? 42 : 0}
            canSend={state.canSend}
            canAbort={state.canAbort}
            canQueueFollowUp={false}
            hasContent={state.hasContent}
            permissionMode="ask"
            isPermissionAutoAcceptInteractive
            permissionModesLock={null}
            dictationActive={false}
            onPickLocalFiles={probe(`${state.id}:files`)}
            onOpenGitHubPicker={probe(`${state.id}:github`)}
            onOpenAttachSheet={probe(`${state.id}:attach-sheet`)}
            onCyclePermissionMode={probe(`${state.id}:permission`)}
            onPrimaryAction={probe(`${state.id}:send`)}
            onAbort={probe(`${state.id}:abort`)}
            onStartDictation={probe(`${state.id}:dictation`)}
            onDictationInsert={() => undefined}
            onDictationInsertAndSend={() => undefined}
            onDictationSendStart={() => undefined}
            onDictationStart={() => undefined}
            onDictationContentHeightChange={() => undefined}
            isBtw={state.isBtw}
            btwSelection={{ agent: undefined, model: null, variant: undefined }}
            waitingForOpenCode={state.waitingForOpenCode ?? false}
            parallelRun={state.parallelRunCount ? { runCount: state.parallelRunCount, launching: false, onLaunch: probe(`${state.id}:launch`) } : null}
          />
        </View>
      ))}
    </View>
  );
}
