import "../../src/host/install";

import { mount, signal, View } from "nsh";
import { Input } from "nsh/base";

import { probe } from "../../harness/probe";
import { renderComposerForm } from "../../src/ui/render-composer-form";
import { composerButtonClass, composerIconClass, composerThemeRadius, initialBtw } from "../../src/ui/render-composer-form.states";

const noop = () => undefined;

function ComposerFormRerunApp() {
  const text = signal("");
  const controls = {
    footerIconButtonClass: composerButtonClass, iconSizeClass: composerIconClass, sendIconSizeClass: "size-4", stopIconSizeClass: "size-3",
    onOpenGitHubPicker: noop, onOpenAttachSheet: noop, onStartDictation: noop,
  };
  const editor = (
    <Input
      testID="rerun-editor" accessibilityLabel="Rerun editor" value={text()}
      onChange={({ value }: { value: string }) => text.set(value)}
      onFocus={() => probe("editor-focus")()} onBlur={() => probe("editor-blur")()}
    />
  );
  const form = renderComposerForm({
    testID: "composer-form", sessionId: "session-rerun", directory: "/rerun", newSessionDraftOpen: false, inputMode: "normal",
    isMobile: false, isVSCode: false, radius: composerThemeRadius, canAbort: false,
    get hasContent() {
      return text().length > 0;
    },
    get canSend() {
      return text().length > 0;
    },
    onPrimaryAction: noop, onAbort: noop, onPickLocalFiles: noop,
    editorSlot: editor,
    dictationHeightHostRef: (view) => {
      if (view) probe("editor-host")();
    },
    pill: { ...controls, message: "" },
    get footer(): Parameters<typeof renderComposerForm>[0]["footer"] {
      return {
        ...controls, messageLength: text().length, sendLabel: text() ? undefined : "Type a message first", footerPaddingClass: "px-2 py-1.5", footerGapClass: "gap-1",
        permissionMode: "ask", permissionModesLock: null, isPermissionAutoAcceptInteractive: true, dictationActive: false,
        onCyclePermissionMode: noop, onDictationInsert: noop, onDictationInsertAndSend: noop,
        onDictationSendStart: noop, onDictationStart: noop, onDictationContentHeightChange: noop, btwSelection: initialBtw,
        waitingForOpenCode: false,
      };
    },
  });
  return <View testID="fixture" class="self-start justify-end bg-background text-foreground" style={{ width: 700, height: 570 }}>{form}</View>;
}

mount(ComposerFormRerunApp);
