import { effect, keymap, untracked } from "nsh";

import { getOrderedListContinuationEdit } from "@/components/chat/composer/text";

import { useShortcutChordCapture } from "../../host/focus";
import { AUTOCOMPLETE_ROW_HEIGHT } from "./autocomplete-overlay";
import type { ComposerProps } from "./Composer";
import type { ComposerEditing } from "./composer-editing";
import type { ComposerCompletion } from "./composer-model";
import { bindEditorKeys } from "./editor-keys";
import type { HistoryDraft } from "./history";
import { createRecall, recallOncePromptsLoad } from "./recall";

export function createComposerKeys(editing: ComposerEditing, props: ComposerProps) {
  const {
    edit, files, canSend, chipPointer, draft, mentionEntries, cited, history, restoreMentions, completedMentions, notifyAttachments,
    pool, notice, trigger, moveSelection, decorate, expanded, shell, caretEdge, activeFocus, composing, externalTrigger,
    suggestionPlacement, insertAtCaret, write, dismissed, suggestions, highlighted, applyCompletion, pick,
  } = editing;

  const send = (direct = false) =>
    edit(() => {
      sendNow(direct);
      return "done";
    });

  const sendNow = (direct: boolean) => {
    if (untracked(files.offered)) return;
    if (files.afterReading(() => sendNow(direct))) return;
    if (props.interceptSend?.() || !untracked(canSend)) return;
    chipPointer.hide();
    const message = { text: untracked(draft), confirmedMentions: mentionEntries(), attachments: untracked(cited) };
    const sent = props.onSend?.(message, { direct });
    if (sent === false) return;
    history.sent(message);
    restoreMentions();
    completedMentions.clear();
    files.forgetPastedIds();
    editing.attachmentDraftGeneration += 1;
    draft.set("");
    editing.input?.commitComposition();
    if (sent === "keep-files") notifyAttachments();
    else pool.set([]);
    files.closeOffer();
    notice.set(null);
    trigger.set(null);
    moveSelection({ start: 0, end: 0 });
    decorate("", null);
    if (untracked(expanded)) setExpanded(false);
  };

  const setExpanded = (next: boolean, focus = true) => {
    expanded.set(next);
    props.onExpandedChange?.(next);
    if (focus) editing.input?.focus();
  };

  const recalls = createRecall({ history, draft, attachments: pool, shell, hasComments: () => props.hasComments === true, caretEdge });
  const shownDraft = () => ({ text: untracked(draft), attachments: untracked(pool) });
  const applyRecalled = (recalled: HistoryDraft | null, caret: "start" | "end") => {
    if (!recalled) return false;
    chipPointer.hide();
    const { text, attachments } = recalls.show(recalled);
    // A paste or pick still being read belongs to the draft it was made in.
    editing.attachmentDraftGeneration += 1;
    completedMentions.clear();
    files.forgetPastedIds();
    trigger.set(null);
    draft.set(text);
    pool.set([...attachments]);
    notifyAttachments();
    const at = caret === "start" ? 0 : text.length;
    moveSelection({ start: at, end: at });
    editing.input?.setSelection(at);
    decorate(text, null);
    props.onDraftChange?.(text, mentionEntries());
    return true;
  };
  const recallsAt = (edge: "start" | "end") => activeFocus() && !composing() && recalls.takesKey(edge);
  const recall = recallOncePromptsLoad({ history, draft, focused: activeFocus, takesUp: () => recallsAt("start"), recall: (step) => applyRecalled(history.step(step, shownDraft()), step === -1 ? "start" : "end") });
  const { enterSends, listTakesKeys, ownedChords } = bindEditorKeys({
    focused: activeFocus,
    mobile: () => props.mobile === true,
    expanded,
    shell,
    choiceOffered: files.offered,
    hostList: () => props.autocomplete,
    hostListOpen: () => externalTrigger() !== null,
    ownListOpen: () => suggestionPlacement() !== null,
    recallsUp: () => recallsAt("start"),
    recallsDown: () => recallsAt("end"),
    send,
    newline: () => insertAtCaret("\n"),
    continueLine: () => {
      const list = untracked(shell) ? null : getOrderedListContinuationEdit(untracked(draft), editing.selection.start, editing.selection.end);
      if (!list) return insertAtCaret("\n");
      edit(() => {
        write(list.insert, { over: list, select: { start: list.selectionStart, end: list.selectionEnd } });
        return "changes";
      });
    },
    recall: (step) => void recall(step),
    keepInline: files.keepInline,
    leaveShell: () => void props.onInputModeChange?.("normal"),
    closeOwnList: () => dismissed.set(true),
    collapse: () => setExpanded(false),
    onEscape: () => props.onEscape,
  });

  effect(() => {
    if (!activeFocus() || props.expanded !== undefined) return;
    return keymap.bind("mod+shift+e", () => setExpanded(!untracked(expanded)), { when: "always" });
  });

  const highlightedItem = () => {
    const items = untracked(suggestions);
    return items[Math.min(untracked(highlighted), items.length - 1)];
  };

  const moveHighlight = (delta: number) => {
    const count = untracked(suggestions).length;
    if (count === 0) return;
    const next = (untracked(highlighted) + delta + count) % count;
    highlighted.set(next);
    const placement = untracked(suggestionPlacement);
    if (placement && count * AUTOCOMPLETE_ROW_HEIGHT > placement.listHeight) {
      editing.suggestionScroll?.scrollTo({ y: Math.max(0, (next + 1) * AUTOCOMPLETE_ROW_HEIGHT - placement.listHeight), animated: false });
    }
  };

  // React's editor takes Ctrl+P/Ctrl+N while a completion popup is open, and Escape while it closes or leaves
  // something (its preventDefault keeps them from the window dispatcher); the field owns those chords the same way.
  useShortcutChordCapture(ownedChords);

  const complete = (completion: ComposerCompletion) => {
    applyCompletion(completion);
    dismissed.set(true);
  };

  effect(() => {
    if (!suggestionPlacement()) return;
    return keymap.bind(
      {
        up: () => moveHighlight(-1),
        down: () => moveHighlight(1),
        enter: () => pick(highlightedItem()),
        tab: () => pick(highlightedItem()),
      },
      { when: "always", repeat: true },
    );
  });

  effect(() => {
    if (!suggestionPlacement()) return;
    return keymap.bind(
      {
        "ctrl+n": () => moveHighlight(1),
        "ctrl+p": () => moveHighlight(-1),
      },
      { when: "always", forFocus: true, overFocused: true, repeat: true },
    );
  });

  // React's createComposerKeyHandler leaves shell mode on Escape, and on Backspace once the line is empty.
  effect(() => {
    if (!shell() || draft().length !== 0) return;
    return keymap.bind("backspace", () => props.onInputModeChange?.("normal"), { when: "always", forFocus: true, overFocused: true });
  });

  return { send, setExpanded, complete, applyRecalled, shownDraft, enterSends, listTakesKeys, moveHighlight };
}

export type ComposerKeys = ReturnType<typeof createComposerKeys>;
