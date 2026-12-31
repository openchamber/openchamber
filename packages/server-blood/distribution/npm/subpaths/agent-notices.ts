export const RENDER_PAGE_MAX_HTML_LENGTH = 200_000;
export const RENDER_PAGE_MAX_TITLE_LENGTH = 120;
export const RENDER_PAGE_IMAGE_BUDGET_BYTES = 25 * 1024 * 1024;
export const RENDER_PAGE_CLOSED_IN_CHAT_NOTE = "The user did not answer on the page and wrote in the chat instead; their message follows this result. Continue from that message and don't ask the same question on a page again unless they want it.";
export const RENDER_PAGE_CONNECTION_LOST_NOTE = "The connection to OpenChamber was lost while this call waited for the user, so the page is closed and no answer came back. Don't show it again on your own: say what is blocked and end your turn; the user can ask you to continue.";
export const SECRET_REQUEST_CLOSED_IN_CHAT_NOTE = "The user wrote in the chat before the call finished; their message follows this result. If the card was still waiting, they gave no secret; if they pasted one in the chat, tell them to rotate it, since the chat keeps it. A command secret.run had started was stopped.";
export const SECRET_CONNECTION_LOST_NOTE = "The connection to OpenChamber was lost before this call finished, so its card is closed and no result came back. If secret.run had already started its command, that command may have finished or may still be running. Don't call this again on your own: say what is blocked and end your turn; the user can ask you to continue.";
