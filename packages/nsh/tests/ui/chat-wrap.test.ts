import { expect, test } from "nsh/test";

import { useUIStore } from "@/stores/useUIStore";
import { codeBlockLineWrap, setCodeBlockLineWrap, setTableCellWrap, tableCellWrap } from "../../src/stores/chat-wrap";

test("Settings and the toggles in a message change the same wrap settings", () => {
  expect([codeBlockLineWrap(), tableCellWrap()]).toEqual([true, true]);
  useUIStore.getState().setCodeBlockLineWrap(false);
  useUIStore.getState().setTableCellWrap(false);
  expect([codeBlockLineWrap(), tableCellWrap()]).toEqual([false, false]);
  setCodeBlockLineWrap(true);
  setTableCellWrap(true);
  expect([useUIStore.getState().codeBlockLineWrap, useUIStore.getState().tableCellWrap]).toEqual([true, true]);
});
