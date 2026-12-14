import React from "react";
import { keymap } from "nsh";
import type { ListRef, ScrollRef } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import type { useChatTurnNavigation } from "@/components/chat/hooks/useChatTurnNavigation";

type UIState = ReturnType<typeof useUIStore.getState>;

/**
 * React skips a key whose DOM target sits inside a link, button, input, menu, dialog or
 * popper (`closest` over its ignored-target selector), and answers false for a target that
 * is no HTMLElement. NSH has no event targets or DOM elements, so every target is the
 * second kind. What the selector protected holds through the keymap instead: a focused
 * control keeps its own arrow keys (`overFocused: false`), a text input keeps its keys
 * (`when: "notEditing"`), and a menu or dialog in front of the chat blocks the binding
 * through the overlay flags below.
 */
export const shouldIgnoreChatNavigationTarget = (_target: unknown): boolean => false;

const hasBlockingChatOverlay = (state: UIState): boolean => {
  const {
    isAboutDialogOpen,
    isCommandPaletteOpen,
    isFileContentSearchOpen,
    isHelpDialogOpen,
    isProjectActionsDialogOpen,
    isImagePreviewOpen,
    runOverviewKey,
    isSessionSwitcherOpen,
    isSettingsDialogOpen,
  } = state;

  return isAboutDialogOpen
    || isCommandPaletteOpen
    || isFileContentSearchOpen
    || isHelpDialogOpen
    || isProjectActionsDialogOpen
    || isImagePreviewOpen
    || runOverviewKey !== null
    || isSessionSwitcherOpen
    || isSettingsDialogOpen;
};

/**
 * Up and Down step through the chat's turns while the transcript itself holds the keyboard
 * focus, as React's window keydown listener does. React reads `document.activeElement` and
 * checks it is inside the scroll container; NSH tells JS nothing about a focused view, so the
 * owner passes `transcriptFocused` from the transcript list's own `onFocus` / `onBlur` (the
 * list holding the focus, not a control inside it, which React ignores as an interactive
 * target). Without it nothing is bound, as React ignores a key when nothing is focused.
 *
 * React lets an ignored key go on to the page. A keymap binding consumes its key, so the
 * binding exists only while React would act on the key: a session, no expanded input, no
 * blocking overlay and the focus on the transcript.
 */
export const useChatKeyboardNavigation = ({
  currentSessionId,
  isDesktopExpandedInput,
  navigation,
  scrollRef,
  transcriptFocused = false,
}: {
  currentSessionId: string | null;
  isDesktopExpandedInput: boolean;
  navigation: ReturnType<typeof useChatTurnNavigation>;
  scrollRef: React.RefObject<ListRef | ScrollRef | null>;
  transcriptFocused?: boolean;
}): void => {
  const blockingOverlay = useUIStore(hasBlockingChatOverlay);

  React.useEffect(() => {
    if (!currentSessionId || isDesktopExpandedInput) {
      return;
    }

    if (blockingOverlay || !transcriptFocused) {
      return;
    }

    const step = (offset: number) => () => {
      // The flags can change between the store's update and the rebind of this effect.
      if (hasBlockingChatOverlay(useUIStore.getState())) {
        return;
      }

      if (!scrollRef.current) {
        return;
      }

      void navigation.scrollByTurnOffset(offset, { resumePastEnd: false });
    };

    // Plain keystrokes only: Shift, Alt, Control or Command with an arrow is another keystroke,
    // as React returns on any modifier. A held key repeats, as keydown does.
    return keymap.bind({ up: step(-1), down: step(1) }, { when: "notEditing", repeat: true });
  }, [blockingOverlay, currentSessionId, isDesktopExpandedInput, navigation, scrollRef, transcriptFocused]);
};
