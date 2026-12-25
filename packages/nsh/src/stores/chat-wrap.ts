import { useUIStore } from "@/stores/useUIStore";

import { select } from "../state/bind";

export const codeBlockLineWrap = select(useUIStore, (state) => state.codeBlockLineWrap);
export const tableCellWrap = select(useUIStore, (state) => state.tableCellWrap);

export const setCodeBlockLineWrap = (value: boolean) => useUIStore.getState().setCodeBlockLineWrap(value);
export const setTableCellWrap = (value: boolean) => useUIStore.getState().setTableCellWrap(value);
