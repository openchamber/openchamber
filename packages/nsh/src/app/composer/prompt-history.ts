// The chat composer's prompt history, as React's useComposerDraftHistory and useComposerMobileActions
// build it: the session's prompts (React's useTranscriptHistory, the first text of each user message
// before a staged revert) merged with the persisted input history (useInputHistoryStore, by its
// scope) through buildComposerHistoryValues; the sent prompt is recorded there, as React's send does.
// The native transcript signals tell the composer when to reload the server's full message records.
// A new-session draft has its own history,
// keyed as React keys it (the draft's directory and `draft`), with no transcript; with the global
// scope it shows the runtime's whole input history. The history search opens with
// `search_prompt_history` (mod+up by default) while the composer has the focus, as React's key
// handler routes it to the composer that holds the focus, with the selected text as its query.
import { cleanup, effect, keymap, signal, untracked } from "nsh";
import { Transcript, type TranscriptChange } from "openchamber-native";

import { buildComposerHistoryValues, buildInputHistoryNavigatorIdentity } from "@/components/chat/inputHistory";
import { isLikelyAbsolutePath, toServerFileUrl } from "@/components/chat/composer/attachments/filePaths";
import type { PromptHistoryCandidate } from "@/components/chat/composer/state/promptHistorySearch";
import { opencodeClient } from "@/lib/opencode/client";
import { getEffectiveShortcutCombo } from "@/lib/shortcuts/effectiveCombo";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { createInputHistoryIdentity, createInputHistorySubmission, selectInputHistoryEntries, useInputHistoryStore } from "@/stores/useInputHistoryStore";
import type { AttachedFile } from "@/stores/types/sessionTypes";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import { forgetHistoryWindow, readHistoryWindow } from "../chat/history-window";
import { toNshChord } from "../../host/shortcut-bridge";
import { transcript as openTranscript } from "../../sources/desktop-data";
import { memo, select, track } from "../../state/bind";
import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import type { FloatingPanelClearance } from "../../ui/composer-floating-panel";
import type { Attachment } from "../../ui/composer/attachments";
import { allocateComposerAttachmentId } from "../../ui/composer/attachments";
import type { ComposerApi } from "../../ui/composer/Composer";
import type { HistoryDraft, HistorySource } from "../../ui/composer/history";
import { holdsTranscriptPrompts, transcriptHistoryOf } from "./transcript-prompts";

/** React's initial message page (sync/session-message-loader.ts INITIAL_MESSAGE_PAGE_SIZE). */
const PROMPT_PAGE_SIZE = 100;

// React restores a history entry's files as AttachedFile; the NSH composer holds them as restored files.
const toAttachment = (file: AttachedFile): Attachment => ({
  id: allocateComposerAttachmentId(),
  filename: file.filename,
  mimeType: file.mimeType,
  size: file.size,
  source: "pick",
  restoredFile: {
    url: file.serverPath && isLikelyAbsolutePath(file.serverPath) ? toServerFileUrl(file.serverPath) : file.dataUrl,
    filename: file.filename,
  },
});

/** React's inlineDraftSessionKey of a new-session draft: its history has its own bucket and no transcript. */
const DRAFT_HISTORY_KEY = "draft";

/**
 * React's send records the prompt in the input history (sendMessage's appendSubmissions), under the
 * runtime the send was made in and only while that runtime is current, as React checks the captured
 * runtime first: a server switched meanwhile gets nothing. Files sent as bytes are not restorable
 * there. True when it recorded.
 */
export function recordInputHistory(
  runtimeKey: string, sessionId: string, directory: string | null, text: string, attachments: readonly Attachment[] = [],
): boolean {
  if (getRuntimeKey() !== runtimeKey || !directory || (!text.trim() && !attachments.length)) return false;
  const target = createInputHistoryIdentity(runtimeKey, directory, sessionId);
  if (!target) return false;
  const files = attachments.map((attachment): AttachedFile => ({
    id: String(attachment.id),
    file: new File([], attachment.filename, { type: attachment.mimeType }),
    filename: attachment.filename,
    mimeType: attachment.mimeType,
    size: attachment.size,
    dataUrl: attachment.restoredFile?.url ?? "",
    source: "local",
  }));
  useInputHistoryStore.getState().appendSubmissions(target, [createInputHistorySubmission(text, files)]);
  return true;
}

export function createComposerPromptHistory(options: {
  /** The open session, or null for the new-session draft: the input history's identity. */
  sessionId: () => string | null;
  /** The session whose prompts ArrowUp walks, when it is not `sessionId` (React's btw composer reads the fork's). */
  transcript?: () => { sessionId: string; directory: string | null; side?: "btw" | "panel" } | null;
  directory: () => string | null;
  inputMode: () => "normal" | "shell";
  composer: () => ComposerApi | null;
  /** The open search's height above the composer, null once it closes (React's publishFloatingPanelClearance). */
  onClearanceChange?: (clearance: FloatingPanelClearance | null) => void;
}) {
  const composerFocused = signal(false);
  // React's inputHistoryIdentity: the session, or the draft's own key in the draft's directory.
  const identity = memo(() => {
    const directory = options.directory();
    return directory ? createInputHistoryIdentity(getRuntimeKey(), directory, options.sessionId() ?? DRAFT_HISTORY_KEY) : null;
  }, (a, b) => a?.runtimeKey === b?.runtimeKey && a?.directory === b?.directory && a?.sessionId === b?.sessionId);
  const transcript = memo(() => {
    if (options.transcript) return options.transcript();
    const target = identity();
    return target && options.sessionId() !== null ? { sessionId: target.sessionId, directory: target.directory } : null;
  }, (a, b) => a?.sessionId === b?.sessionId && a?.directory === b?.directory && a?.side === b?.side);
  const loaded = signal<{
    target: NonNullable<ReturnType<typeof transcript>>;
    runtimeKey: string;
    items: Awaited<ReturnType<typeof opencodeClient.getSessionMessages>>["items"];
  } | null>(null);
  const loading = signal(false);
  const revert = signal<string | undefined>(undefined);
  let retryLoad: (() => void) | undefined;

  effect(() => {
    const runtimeKey = getRuntimeKey();
    const target = transcript();
    loaded.set(null);
    revert.set(undefined);
    loading.set(target !== null);
    if (!target) return;
    let live = true;
    const isCurrent = captureRuntimeInstance();
    const stagedMarker = (state: ReturnType<typeof useGlobalSessionsStore.getState>) =>
      state.entityById.get(target.sessionId)?.revert?.messageID;
    revert.set(stagedMarker(useGlobalSessionsStore.getState()));
    const stopRevert = useGlobalSessionsStore.subscribe((state, previous) => {
      const marker = stagedMarker(state);
      if (live && isCurrent() && marker !== stagedMarker(previous)) revert.set(marker);
    });
    let nativeMarker: { id: string | undefined } | undefined;
    const userMessages = new Set<string>();
    let newestPrompt: string | undefined;
    let limit = PROMPT_PAGE_SIZE;
    let reading = false;
    let dirty = false;
    let replacedWhileReading: NonNullable<TranscriptChange["messages"]> | null = null;
    const refresh = async () => {
      if (!live || !isCurrent()) return;
      if (reading) { dirty = true; return; }
      reading = true;
      let items: Awaited<ReturnType<typeof readHistoryWindow>>["items"] = [];
      try {
        const page = await readHistoryWindow(target.sessionId, target.directory, limit);
        items = page.items;
        if (live && isCurrent()) {
          for (const { info } of page.items) if (info.role === "user") userMessages.add(info.id);
          loaded.set({ target, runtimeKey, items: page.items });
          retryLoad = undefined;
          loading.set(false);
        }
      } catch (error) {
        if (live && isCurrent()) {
          console.warn("[composer] prompt history could not load", error);
          retryLoad = () => { loading.set(true); void refresh(); };
          const anotherReadFollows = dirty;
          if (!anotherReadFollows) loading.set(false);
        }
      } finally {
        reading = false;
        if (replacedWhileReading && !holdsTranscriptPrompts(items, replacedWhileReading)) {
          forgetHistoryWindow(target.sessionId, target.directory);
          dirty = true;
        }
        replacedWhileReading = null;
        if (dirty) { dirty = false; void refresh(); }
      }
    };
    const changed = (changes: TranscriptChange[]) => {
      if (!live || !isCurrent()) return;
      if (!target.side && untracked(openTranscript).session !== target.sessionId) return;
      let refreshNeeded = false;
      let outdated = false;
      let replacement: typeof replacedWhileReading = null;
      for (const change of changes) {
        if (change.kind === "replace" || change.kind === "prepend") {
          if (change.kind === "replace") {
            userMessages.clear();
            const newest = change.messages?.findLast((message) => message.role === "user")?.id;
            if (newestPrompt !== undefined && newest !== newestPrompt) outdated = true;
            newestPrompt = newest;
            const marker = change.revert?.messageId;
            // A repeated native snapshot must not undo a newer staged store update.
            if (!nativeMarker || nativeMarker.id !== marker) {
              nativeMarker = { id: marker };
              revert.set(marker);
            }
          } else {
            limit += change.messages?.length ?? 0;
          }
          for (const message of change.messages ?? []) if (message.role === "user") userMessages.add(message.id);
          if (change.kind === "replace") replacement = change.messages ?? [];
          else refreshNeeded = true;
        } else if (change.kind === "message" && change.message) {
          if (change.message.role === "user") {
            userMessages.add(change.message.id);
            newestPrompt = change.message.id;
          }
          if (change.message.role !== "assistant") refreshNeeded = outdated = true;
        } else if (change.kind === "removed" && change.message) {
          userMessages.delete(change.message.id);
          refreshNeeded = outdated = true;
        } else if (change.kind === "part" && change.part?.kind === "text" && userMessages.has(change.part.messageId)) {
          refreshNeeded = outdated = true;
        }
      }
      const held = untracked(loaded);
      if (replacement && !reading && held && !holdsTranscriptPrompts(held.items, replacement)) outdated = true;
      if (outdated) forgetHistoryWindow(target.sessionId, target.directory);
      if (replacement && reading && !outdated) replacedWhileReading = replacement;
      else if (replacement) refreshNeeded = true;
      if (refreshNeeded) void refresh();
    };
    const stop = target.side ? Transcript.subscribeSide(target.side === "panel", changed) : Transcript.subscribe(changed);
    void refresh();
    return () => { live = false; retryLoad = undefined; stopRevert(); stop(); };
  });

  const scope = select(useInputHistoryStore, (state) => state.scope);
  const navigatorIdentity = memo(() => `${buildInputHistoryNavigatorIdentity(scope(), identity())}\n${options.inputMode()}`);
  const values = memo((): readonly HistoryDraft[] => {
    const target = identity();
    const inputMode = options.inputMode();
    const entries = inputMode === "normal" ? selectInputHistoryEntries(track(useInputHistoryStore), target) : [];
    const page = loaded();
    const items = page && page.target === transcript() && page.runtimeKey === getRuntimeKey() ? page.items : [];
    const { history: prompts, commands } = transcriptHistoryOf(items, revert());
    return buildComposerHistoryValues({ inputMode, scope: scope(), prompts, commands, entries })
      .map((value) => ({ text: value.text, attachments: value.attachments.map(toAttachment) }));
  });
  const source: HistorySource = () => ({ values: values(), identity: navigatorIdentity(), loading: loading() && (scope() === "session" || options.inputMode() === "shell") });

  // React's promptHistorySearch state: open for one history identity, closed when it changes.
  const search = signal<{ identity: string; initialQuery: string } | null>(null);
  const open = memo(() => search()?.identity === navigatorIdentity());
  effect(() => {
    if (search() && !open()) search.set(null);
  });

  const shortcutOverrides = select(useUIStore, (state) => state.shortcutOverrides);
  // React's guards: while an autocomplete or a large-paste offer holds the keys the key stays unbound,
  // so it reaches the field, as React's declined key does.
  effect(() => {
    const composer = options.composer();
    if (!composer || !composerFocused() || open() || composer.historySearchQuery() === null) return;
    const combo = getEffectiveShortcutCombo("search_prompt_history", shortcutOverrides()).trim();
    if (!combo || /\s/.test(combo)) return;
    return keymap.bind(toNshChord(combo), () => {
      const initialQuery = untracked(() => composer.historySearchQuery());
      if (initialQuery === null || shortcutRegistry.isSuspended()) return;
      search.set({ identity: untracked(navigatorIdentity), initialQuery });
    }, { when: "always" });
  });

  const close = (reason: "dismiss" | "blur") => {
    search.set(null);
    if (reason === "dismiss") setTimeout(() => options.composer()?.focus(), 0);
  };
  cleanup(() => search.set(null));

  // One object for the form: the panel stays mounted while its inputs change.
  const panel = {
    get history() { return values(); },
    get initialQuery() { return search()?.initialQuery ?? ""; },
    olderRequest: 0,
    onPick: (candidate: PromptHistoryCandidate<Attachment>) => {
      if (!untracked(open)) return;
      if (!options.composer()?.pickHistory(candidate.index, candidate.value)) return;
      search.set(null);
      options.composer()?.focus();
    },
    onClose: close,
    onClearanceChange: (clearance: FloatingPanelClearance | null) => options.onClearanceChange?.(clearance),
  };

  return {
    source,
    open,
    panel,
    setFocused: (focused: boolean) => {
      composerFocused.set(focused);
      if (focused) retryLoad?.();
    },
    record: recordInputHistory,
  };
}
