import { context } from "nsh";

import type { FormState } from "@/components/chat/uiBlocks/blockForm";

const EMPTY_FORM: FormState = {
  values: {},
  setValue: () => undefined,
  press: () => undefined,
  disabled: true,
  chosen: new Map(),
  folds: false,
  titles: new Set(),
  notes: new Map(),
  setNote: () => undefined,
  answerWithNote: () => undefined,
  reopen: () => undefined,
  fieldNotes: new Map(),
  setFieldNote: () => undefined,
};

export const FormContext = context<() => FormState>(() => EMPTY_FORM);

export const TestIDContext = context<string | undefined>(undefined);
