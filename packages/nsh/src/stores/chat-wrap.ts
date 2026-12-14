import { signal } from "nsh";
import { z } from "zod";

import { localStorage } from "../state/storage";

const KEY = "ui-store";

type WrapField = "codeBlockLineWrap" | "tableCellWrap";

const persistedRecord = z.looseObject({ state: z.looseObject({}).optional().catch(undefined) });
const wrapSetting = z.boolean().catch(true);

const read = (): z.infer<typeof persistedRecord> => {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = persistedRecord.safeParse(raw ? JSON.parse(raw) : null);
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
};

const stored = (field: WrapField): boolean => wrapSetting.parse(read().state?.[field]);

const write = (field: WrapField, value: boolean) => {
  const record = read();
  localStorage.setItem(KEY, JSON.stringify({ ...record, state: { ...record.state, [field]: value } }));
};

export const codeBlockLineWrap = signal(stored("codeBlockLineWrap"));
export const tableCellWrap = signal(stored("tableCellWrap"));

export function setCodeBlockLineWrap(value: boolean) {
  codeBlockLineWrap.set(value);
  write("codeBlockLineWrap", value);
}

export function setTableCellWrap(value: boolean) {
  tableCellWrap.set(value);
  write("tableCellWrap", value);
}
