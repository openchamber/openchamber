import React from "react";
import { keymap } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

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
 * Alt+Up and Alt+Down step through the chat's prompts while the transcript itself holds the
 * keyboard focus, as React's document keydown listener does. React checks that
 * `document.activeElement` is inside the scroll container and no control; the owner passes that as
 * `transcriptFocused`, from the transcript list's own `onFocus` and `onBlur`.
 *
 * React lets an ignored key go on to the page. A keymap binding consumes its key, so the
 * binding exists only while React would act on the key: a session, no expanded input, no
 * blocking overlay and the focus on the transcript.
 */
export const useChatKeyboardNavigation = ({
  currentSessionId,
  isDesktopExpandedInput,
  navigation,
  transcriptFocused,
}: {
  currentSessionId: string | null;
  isDesktopExpandedInput: boolean;
  navigation: { scrollByTurnOffset: (offset: number, options?: { resumePastEnd?: boolean }) => void };
  transcriptFocused: boolean;
}): void => {
  const blockingOverlay = useUIStore(hasBlockingChatOverlay);

  React.useEffect(() => {
    if (!currentSessionId || isDesktopExpandedInput || blockingOverlay || !transcriptFocused) {
      return;
    }

    const step = (offset: number) => () => {
      // The flags can change between the store's update and the rebind of this effect.
      if (hasBlockingChatOverlay(useUIStore.getState())) {
        return;
      }

      navigation.scrollByTurnOffset(offset, { resumePastEnd: false });
    };

    return keymap.bind({ "alt+up": step(-1), "alt+down": step(1) }, { when: "notEditing", repeat: true });
  }, [blockingOverlay, currentSessionId, isDesktopExpandedInput, navigation, transcriptFocused]);
};
