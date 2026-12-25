import type { SessionEntry } from "./suggestions";

export const COMPOSER_LINE_HEIGHT = 21;
/** React's phone editor (`typography-markdown`, 16/24) where the desktop one is `typography-ui-label` (14/21). */
export const PHONE_COMPOSER_LINE_HEIGHT = 24;
export const COMPOSER_FONT_SIZE = 14;
export const COMPOSER_MAX_LINES = 8;
export const PHONE_COMPOSER_MAX_LINES = 16;
export const COMMIT_WAIT_MS = 300;
export const CHANGE_WAIT_MS = 150;
/** A completion the host picked: the text that replaces the trigger (or the whole draft), with the mention or session it confirms. */
export type ComposerCompletion = { insert: string; whole?: boolean; confirms?: string; session?: SessionEntry };
export type Edit = () => "changes" | "done";

export type Waiting = "composition" | "settle" | "change" | null;
