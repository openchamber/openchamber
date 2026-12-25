import type { ActionRow } from "./action-text";

export const hasActionText = (row: ActionRow) => row.kind === "user" ? row.partIds.length > 0 : row.hasText;
