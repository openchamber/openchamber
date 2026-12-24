import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { composerFooterClasses } from "../../src/ui/composer-footer.states";
import { ComposerSlot, type ComposerSlotProps } from "../../src/ui/composer-slot";
import { composerSlotHeight, composerSlotStates } from "../../src/ui/composer-slot.states";
import { Composer } from "../../src/ui/composer/Composer";
import { renderComposerForm } from "../../src/ui/render-composer-form";
import { initialBtw } from "../../src/ui/render-composer-form.states";
import { probe } from "../probe";

const noop = () => undefined;
const { radius, ...footerClasses } = composerFooterClasses.desktop;

type SlotInput = Parameters<NonNullable<ComposerSlotProps["renderChatInput"]>>[0];

function SlotComposer(props: { id: string; slot: SlotInput }) {
  const controls = {
    ...footerClasses, onOpenGitHubPicker: noop, onOpenAttachSheet: noop, onStartDictation: noop,
  };
  return renderComposerForm({
    testID: `${props.id}-form`, sessionId: null, directory: null, newSessionDraftOpen: false, inputMode: "normal",
    isMobile: false, isVSCode: false, radius: Number.parseInt(radius, 10), hasContent: false, canSend: false, canAbort: false,
    onPrimaryAction: noop, onAbort: noop, onPickLocalFiles: noop,
    editorSlot: (
      <Composer bare placeholder={t("chat.chatInput.placeholder.selectSession")} testID={`${props.id}-editor`} onSend={() => props.slot.scrollToBottom()} />
    ),
    pill: { ...controls, message: "" },
    footer: {
      ...controls, messageLength: 0, permissionMode: "ask", permissionModesLock: null, isPermissionAutoAcceptInteractive: false,
      dictationActive: false, waitingForOpenCode: false, btwSelection: initialBtw, onCyclePermissionMode: noop, onDictationInsert: noop, onDictationInsertAndSend: noop,
      onDictationSendStart: noop, onDictationStart: noop, onDictationContentHeightChange: noop,
    },
  });
}

export function ComposerSlotFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {composerSlotStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height: composerSlotHeight, direction }} class="relative">
          <ComposerSlot
            {...props}
            testID={id}
            draftBottomPadding={48}
            attachComposerSlot={probe(`${id}:attachComposerSlot`)}
            onResumeToLatest={probe(`${id}:resume`)}
            onStatusOverlayNode={probe(`${id}:status-overlay`)}
            scrollToBottomOnSend={probe(`${id}:send`)}
            onAbortOperation={(sessionId) => probe(`${id}:stop:${sessionId}`)()}
            renderChatInput={(slot) => <SlotComposer id={id} slot={slot} />}
          />
        </View>
      ))}
    </View>
  );
}
