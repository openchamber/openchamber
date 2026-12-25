import { signal } from "nsh";

import { keepAcrossReruns } from "../lib/keep-across-reruns";

export const MAX_PASTE_COLUMN = 256;
// TableGrid re-runs when the app's focused-field state changes; keep the search controls across it.
export const tableSearch = keepAcrossReruns(() => ({ open: signal(false), query: signal("") }));
export type CellText = { row: number; column: number; input: string };
export type CellPosition = { row: number; column: number };
export type ColumnWidths = Readonly<Record<number, number>>;

export const MAX_FILTER_VALUES = 500;
export const CHAR_WIDTH = 7.5;
export const CELL_PADDING = 17;
export const ROW_KEY = "__row";
export const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);
