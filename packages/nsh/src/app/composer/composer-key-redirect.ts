import type { KeyEvent } from "nsh";

/**
 * React's composer input redirect (hooks/useKeyboardShortcuts → inputRedirect.redirectKey): a printable
 * character typed while the keyboard is not in a text field goes into the chat input, wherever the press
 * landed. NSH has no document keydown to hang that on, so the shell captures the typing keys
 * (View.onKeyDown with captureKeys="text" in app/shell) and the composer on screen answers them here.
 * The composer declines by itself when it is not visible or already has the focus, exactly as
 * redirectKey does in React.
 */
let forward: ((event: KeyEvent) => boolean) | null = null;

export const setComposerKeyRedirect = (next: ((event: KeyEvent) => boolean) | null): void => {
  forward = next;
};

export const redirectKeyToComposer = (event: KeyEvent): boolean => forward?.(event) ?? false;
