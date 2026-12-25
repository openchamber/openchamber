import { effect, signal, untracked } from "nsh";

import { MAX_MOBILE_COMPOSER_LINES, MAX_VISIBLE_COMPOSER_LINES } from "@/components/chat/composer/input/composerInputLimits";
import { appendInlineText } from "@/components/chat/composer/text";
import type { ChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { useConfigStore } from "@/stores/useConfigStore";

import { select } from "../../state/bind";
import type { ComposerApi } from "../../ui/composer/Composer";
import type { ComposerDictationProps } from "../../ui/composer-dictation";
import {
  composerRecordingEngine, followMovedRecording, recordingActive, recordingDownloadPercent, recordingToggle, requestRecordingToggle, showRecordingComposer,
  type RecordingComposer,
} from "./composer-recording";
import { createComposerDictationTrigger } from "./dictation-trigger";

const LINE_HEIGHT = 20;
const noop = () => undefined;

type Classes = Pick<ComposerDictationProps, "footerIconButtonClass" | "footerPaddingClass" | "iconSizeClass" | "sendIconSizeClass">;

type Editor = Pick<ComposerApi, "text" | "send" | "focus">;

type Host<E extends Editor> = Pick<RecordingComposer, "place"> & {
  editor: () => E | undefined;
  setText: (editor: E, text: string) => void;
  blocked: () => boolean;
  promptReadOnly: () => boolean;
  drafts: { recover: (identity: ChatDraftIdentity, text: string, confirmedMentions: Iterable<string>) => void };
  mobile: boolean;
  classes: Classes;
  shortcut: () => string;
  aside: () => boolean;
  mobileShell: { onDictationActiveChange: (active: boolean) => void; holdDictationSend: (held: boolean) => void } | undefined;
};

export function createComposerDictationHost<E extends Editor>(host: Host<E>) {
  const trigger = createComposerDictationTrigger({ isVSCode: false, shortcut: host.shortcut });
  const autoSend = select(useConfigStore, (state) => state.dictationAutoSend);
  const contentHeight = signal<number | null>(null);
  const start = () => requestRecordingToggle(true);

  const write = (text: string, send: boolean) => {
    const editor = host.editor();
    if (editor) {
      host.setText(editor, appendInlineText(editor.text(), text));
      if (send && !untracked(host.promptReadOnly) && !untracked(host.blocked)) editor.send();
      else editor.focus();
    }
    host.mobileShell?.holdDictationSend(false);
  };
  effect(() => {
    if (host.aside()) return;
    untracked(() => showRecordingComposer({
      place: host.place,
      insert: (text) => write(text, false),
      send: (text) => write(text, true),
      keep: (identity, text) => host.drafts.recover(identity, text, []),
    }));
  });

  const engineProps = {
    get supported() { return trigger.footer().dictationSupported; },
    get dictationEnabled() { return trigger.footer().dictationProps.dictationEnabled; },
    get dictationShortcut() { return trigger.footer().dictationShortcut; },
    get dictationAutoSend() { return autoSend() && !host.promptReadOnly(); },
    get downloadPercent() { return recordingDownloadPercent(); },
    get toggleRequest() { return recordingToggle(); },
    dictation: composerRecordingEngine,
  };
  const heightChange = (height: number | null) => contentHeight.set(height);

  return {
    footer: () => ({
      ...trigger.footer(),
      dictationActive: recordingActive(),
      onStartDictation: start,
      onDictationInsert: noop,
      onDictationInsertAndSend: noop,
      onDictationSendStart: noop,
      onDictationStart: noop,
      onDictationContentHeightChange: noop,
    }),
    pill: () => ({ ...trigger.pill(), onStartDictation: start }),
    active: recordingActive,
    followMoved: followMovedRecording,
    contentHeight,
    heightLimit: (host.mobile ? MAX_MOBILE_COMPOSER_LINES : MAX_VISIBLE_COMPOSER_LINES) * LINE_HEIGHT,
    overlayVisible: () => host.mobile && recordingActive() && !host.aside(),
    overlay: Object.defineProperties({
      ...host.classes,
      onInsert: noop,
      onInsertAndSend: noop,
      onSendStart: () => host.mobileShell?.holdDictationSend(true),
      onActiveChange: (active: boolean) => {
        host.mobileShell?.onDictationActiveChange(active);
        if (!active) host.mobileShell?.holdDictationSend(false);
      },
      onContentHeightChange: heightChange,
    }, Object.getOwnPropertyDescriptors(engineProps)),
  };
}
