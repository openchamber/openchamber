export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue | undefined };

const BYTE_ORDER_MARK = '\uFEFF';

export const stripByteOrderMark = (text: string): string => (text.startsWith(BYTE_ORDER_MARK) ? text.slice(1) : text);

export const parseJsonFileText = (text: string): JsonValue => JSON.parse(stripByteOrderMark(text));
