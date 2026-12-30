// external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/server/src/handlers/message.ts The cursor is base64url JSON of the anchor, the order and the direction.
const cursorAt = (messageID: string, order: "asc" | "desc"): string =>
  btoa(JSON.stringify({ id: messageID, order, direction: "next" }))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")

export const olderMessagesCursor = (messageID: string): string => cursorAt(messageID, "desc")

export const newerMessagesCursor = (messageID: string): string => cursorAt(messageID, "asc")
