import { useEffect, useRef } from "react";
import type { KeyEvent } from "nsh";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

type MiniChatAction =
  | "focus_input" | "search_prompt_history" | "new_mini_chat" | "new_chat"
  | "open_model_selector" | "cycle_thinking_variant" | "cycle_favorite_model_forward"
  | "cycle_favorite_model_backward" | "toggle_dictation";

type Handlers = Record<MiniChatAction, (event: KeyEvent) => boolean | void>;

export type MiniChatShortcutHost = {
  bind: (handlers: Handlers) => () => void;
  focusInput: () => void;
  searchPromptHistory: (event: KeyEvent) => boolean | void;
  openDraftMiniChat: () => boolean | void;
  hasBtwComposer: () => boolean;
  cycleThinkingVariant: (sessionId: string | null) => boolean;
  cycleFavoriteModel: (direction: -1 | 1) => boolean | void;
  toggleDictation: () => void;
};

export function useMiniChatKeyboardShortcuts(host: MiniChatShortcutHost) {
  const hostRef = useRef(host);
  hostRef.current = host;
  const bind = host.bind;
  useEffect(() => {
    const mainComposer = (action: (current: MiniChatShortcutHost) => boolean | void) => {
      const current = hostRef.current;
      return current.hasBtwComposer() ? false : action(current);
    };
    return bind({
      focus_input: () => hostRef.current.focusInput(),
      search_prompt_history: (event) => hostRef.current.searchPromptHistory(event),
      new_mini_chat: () => hostRef.current.openDraftMiniChat(),
      new_chat: () => {
        const state = useSessionUIStore.getState();
        state.openNewSessionDraft(state.currentSessionId && state.currentSessionDirectory
          ? { directoryOverride: state.currentSessionDirectory }
          : undefined);
        hostRef.current.focusInput();
      },
      open_model_selector: () => mainComposer(() => {
        const state = useUIStore.getState();
        state.setModelSelectorOpen(!state.isModelSelectorOpen);
      }),
      cycle_thinking_variant: () => mainComposer((current) =>
        current.cycleThinkingVariant(useSessionUIStore.getState().currentSessionId)),
      cycle_favorite_model_forward: () => mainComposer((current) => current.cycleFavoriteModel(1)),
      cycle_favorite_model_backward: () => mainComposer((current) => current.cycleFavoriteModel(-1)),
      toggle_dictation: () => mainComposer((current) => current.toggleDictation()),
    });
  }, [bind]);
}
