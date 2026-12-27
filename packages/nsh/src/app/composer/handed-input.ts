import { effect, untracked } from "nsh";

import { appendInlineText, appendWithLineBreaks, withLeadingSlashCommand } from "@/components/chat/composer/text";
import { useInputStore } from "@/sync/input-store";

import type { createLiveDrafts } from "../../chat/live-drafts";
import { select } from "../../state/bind";
import type { ComposerApi } from "../../ui/composer/Composer";
import { addPendingFiles, showPendingRestore } from "./pending-draft";

type HandedInputHost = {
  pinned: string | null;
  api: () => ComposerApi | null;
  key: () => string;
  drafts: ReturnType<typeof createLiveDrafts>;
  sessionId: () => string | null;
  composerId: () => string | null;
  directory: () => string;
  draftId: () => number | null;
  draftReady: () => boolean;
  blocked: () => boolean;
  holdsFiles: () => boolean;
  focusEditor: () => void;
  setEditorText: (editor: ComposerApi, text: string) => void;
  submitPreset: (text: string, type: "command" | "skill") => void;
};

// What other surfaces hand the composer through the input store, taken once by the composer on
// screen (React's usePendingComposerText, the attachment intake and useComposerExternalSubmits):
// into the shown session's or draft's editor, so a send in flight keeps its own snapshot.
export function takeHandedInput(host: HandedInputHost) {
  const { pinned, api, key, drafts, focusEditor, setEditorText, submitPreset, blocked } = host;
  const pendingText = select(useInputStore, (state) => state.pendingInputText);
  const pendingTarget = select(useInputStore, (state) => state.pendingInputTarget);
  const sessionRestores = select(useInputStore, (state) => state.pendingSessionRestores);
  const composerRestore = select(useInputStore, (state) => state.pendingComposerRestore);

  effect(() => {
    const editor = api();
    pendingText();
    pendingTarget();
    sessionRestores();
    const restore = composerRestore();
    key();
    const sessionId = host.sessionId();
    if (!editor) return;
    untracked(() => {
      const store = useInputStore.getState();
      const composerId = host.composerId();
      if (restore && composerId) {
        showPendingRestore({ restore, composerId, directory: host.directory(), key: key(), drafts, editor });
      }
      const restored = sessionId ? store.consumePendingSessionRestore(sessionId) : null;
      if (restored !== null) setEditorText(editor, restored);
      const pending = store.consumePendingInputText(pinned);
      if (pending?.text) {
        const current = editor.text();
        if (pending.mode === "append") {
          if (pending.text.trim()) setEditorText(editor, appendWithLineBreaks(current, pending.text));
        } else if (pending.mode === "append-inline") setEditorText(editor, appendInlineText(current, pending.text));
        else if (pending.mode === "slash-command") setEditorText(editor, withLeadingSlashCommand(current, pending.text));
        else setEditorText(editor, pending.text);
      }
      if (restored !== null || pending?.text) setTimeout(focusEditor, 0);
    });
  });

  if (pinned !== null) return;

  const pendingFiles = select(useInputStore, (state) => state.attachedFiles);
  const pendingPreset = select(useInputStore, (state) => state.pendingPresetSubmit);
  const pendingDraftSubmit = select(useInputStore, (state) => state.pendingDraftSubmit);
  effect(() => {
    const editor = api();
    const files = pendingFiles();
    if (!editor || files.length === 0 || host.holdsFiles()) return;
    untracked(() => {
      useInputStore.getState().setAttachedFiles([]);
      addPendingFiles({ files, key: key(), drafts, editor });
    });
  });

  effect(() => {
    const editor = api();
    if (!editor || pendingPreset() === null) return;
    untracked(() => {
      const preset = useInputStore.getState().consumePendingPresetSubmit();
      if (preset) submitPreset(preset.text, preset.type);
    });
  });

  effect(() => {
    const editor = api();
    const pending = pendingDraftSubmit();
    const draftId = host.draftId();
    if (!editor || pending === null) return;
    if (draftId === pending.draftId && !host.draftReady()) return;
    untracked(() => {
      const text = useInputStore.getState().consumePendingDraftSubmit(draftId);
      if (!text) return;
      if (editor.controls.hasContent()) {
        setEditorText(editor, appendWithLineBreaks(editor.text(), text));
        return;
      }
      setEditorText(editor, text);
      if (!blocked()) editor.send();
    });
  });
}
