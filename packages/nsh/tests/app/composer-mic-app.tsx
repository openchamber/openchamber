import "../../src/host/install";

import { host, mount, View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { createComposerDictationTrigger } from "../../src/app/composer/dictation-trigger";
import { Button } from "../../src/ui/button";
import { ComposerFooter } from "../../src/ui/composer-footer";
import { composerFooterClasses } from "../../src/ui/composer-footer.states";
import { installFakeCapture } from "../helpers/fake-capture";

const scenario = String(host.params.case ?? "host");
useConfigStore.setState({ dictationEnabled: host.params.dictation !== "off" });
if (host.params.capture !== "off") installFakeCapture();

const noop = () => undefined;

function Footer(props: { isBtw: boolean; testID: string }) {
  const dictation = createComposerDictationTrigger({ isVSCode: false, shortcut: () => "" });
  return (
    <View testID={props.testID} style={{ width: 640 }}>
      <ComposerFooter
        {...composerFooterClasses.desktop}
        {...dictation.footer()}
        isMobile={false}
        isVSCode={false}
        sessionId="ses-1"
        newSessionDraftOpen={false}
        messageLength={0}
        canSend={false}
        canAbort={false}
        canQueueFollowUp={false}
        hasContent={false}
        permissionMode="ask"
        isPermissionAutoAcceptInteractive={false}
        permissionModesLock={null}
        dictationActive={false}
        onPickLocalFiles={noop}
        onOpenGitHubPicker={noop}
        onOpenAttachSheet={noop}
        onCyclePermissionMode={noop}
        onPrimaryAction={noop}
        onAbort={noop}
        onStartDictation={noop}
        onDictationInsert={noop}
        onDictationInsertAndSend={noop}
        onDictationSendStart={noop}
        onDictationStart={noop}
        onDictationContentHeightChange={noop}
        isBtw={props.isBtw}
        btwSelection={{ agent: undefined, model: null, variant: undefined }}
        waitingForOpenCode={false}
      />
    </View>
  );
}

mount(() => (
  <View class="flex-1 bg-background">
    <Footer isBtw={scenario === "btw"} testID={scenario === "btw" ? "btw-footer" : "composer-form-footer"} />
    <Button testID="dictation-off" label="dictation off" onPress={() => useConfigStore.setState({ dictationEnabled: false })} />
    <Button testID="dictation-on" label="dictation on" onPress={() => useConfigStore.setState({ dictationEnabled: true })} />
  </View>
));
