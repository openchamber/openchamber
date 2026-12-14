import type { GuestActionItem } from "@openchamber/sdk";

import { focusChatInput } from "@/components/chat/composer/editor/dom";
import { useGuestActions } from "@/hooks/useGuestSurfaces";
import { guestActionsWhere, type GuestActionEntry } from "@/lib/guests/actions";
import { runGuestAction } from "@/lib/guests/run-action";
import { useI18n } from "@/lib/i18n";
import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { resolveProjectForSessionDirectory } from "@/lib/projectResolution";
import { summarizeSelectionForNotes } from "@/lib/smallModel";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useInputStore } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { registerActiveSelectionToolbar } from "../app/chat/selection-toolbar";
import { useHook } from "../state/hooks/use-hook";
import { getRuntimeKey } from "../state/runtime-switch";
import type { NativeTextSelection, TextSelectionEvent, TextSelectionMenuProps, TextSelectionRect } from "../ui/text-selection-menu";
import { useProjectContextStore } from "./project-context";

/** Copied from React's `components/chat/message/selectionMarkdown` (which reads the DOM): the selection as a fenced Markdown block. */
export const wrapMarkdownSelectionForChat = (markdown: string): string => {
  const longestBacktickRun = Math.max(0, ...Array.from(markdown.matchAll(/`+/g), (match) => match[0].length));
  const fence = "`".repeat(Math.max(3, longestBacktickRun + 1));
  return `${fence}md\n${markdown}\n${fence}`;
};

/**
 * A text part's selection as `TextSelectionMenu` reads one: `PartText` reports each settled
 * selection with its box in the window, which `report` hands on. The text is what a copy gives
 * (NSH's text view), where React serializes the DOM range back to Markdown.
 */
export function createPartSelection(messageId: () => string | null) {
  let listener: ((event: TextSelectionEvent) => void) | null = null;
  let current: { text: string; rect: TextSelectionRect } | null = null;
  const driver: NativeTextSelection = {
    observe: (_container, _options, next) => {
      listener = next;
      return () => {
        if (listener === next) listener = null;
      };
    },
    measure: () => current?.rect ?? null,
    hasSelection: () => current !== null,
    // The text view's own highlight goes too, as React's removeAllRanges(); the view then
    // reports an empty selection, which the menu reads as nothing selected.
    clear: (container) => {
      current = null;
      container.clearSelection();
    },
  };
  const report = (text: string, rect: TextSelectionRect) => {
    current = text ? { text, rect } : null;
    listener?.({ type: "selection", text, markdownText: text, rect, messageId: messageId() });
  };
  return { driver, report };
}

/**
 * What React's TextSelectionMenu reads from its stores, for the live transcript: Comment adds a
 * chat quote to the composer on screen (its address in the input store, the btw composer's while
 * that shows), Add to chat appends the quote to it, Ask opens the btw composer with it.
 */
export function liveSelectionMenuProps(
  sessionId: () => string | null,
  directory: () => string | null,
): Omit<TextSelectionMenuProps, "containerRef" | "readingKey" | "textSelection"> {
  return {
    canReadAloud: false,
    get currentSessionId() {
      return sessionId();
    },
    get selectionDirectory() {
      return directory() ?? "";
    },
    // React's currentProjectRef: the project (or the project of the worktree) the session runs in.
    get currentProjectRef() {
      const resolved = resolveProjectForSessionDirectory(
        useProjectsStore.getState().projects,
        useSessionUIStore.getState().availableWorktreesByProject,
        directory(),
      );
      return resolved ? { id: resolved.id, path: resolved.path } : null;
    },
    summarizeSelectionForNotes: (text, session) => summarizeSelectionForNotes(text, session),
    createNote: async (project, note) => Boolean(await useProjectContextStore.getState().createNote(project, note)),
    focusColumnInput: focusChatInput,
    setPendingInputText: (text, mode, target) => useInputStore.getState().setPendingInputText(text, mode, target),
    requestBtwComposer: (request) => useInputStore.getState().requestBtwComposer(request),
    addDraft: (target, draft) => useInlineCommentDraftStore.getState().addDraft(target, draft),
    mobileCommentController: {
      getScope: () => {
        const inline = useInputStore.getState().composerAddress?.inline ?? null;
        return inline ? { runtimeKey: getRuntimeKey(), directory: inline.directory, sessionKey: inline.sessionKey } : null;
      },
      open: () => false,
    },
    registerActiveSelectionToolbar,
    wrapMarkdownSelectionForChat,
    createChatDraftIdentity,
  };
}

export type GuestSelectionActions = {
  actions: () => readonly GuestActionEntry[];
  run: (entry: GuestActionEntry, item: GuestActionItem) => void;
};

/**
 * React's selection actions of installed guests (`guestActionsWhere(useGuestActions(), "selection")`)
 * and their run (`runGuestAction`), read once per transcript: the menu names the session, message
 * and quote of each run itself.
 */
export function useGuestSelectionActions(): GuestSelectionActions {
  const guests = useHook(() => {
    const { t } = useI18n();
    return { actions: guestActionsWhere(useGuestActions(), "selection"), t };
  });
  return {
    actions: () => guests().actions,
    run: (entry, item) => void runGuestAction(entry, item, guests().t),
  };
}
