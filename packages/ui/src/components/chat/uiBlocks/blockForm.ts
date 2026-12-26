import React from 'react';
import type { z } from 'zod';
import type { BlockValue } from './catalog';
import type { UiBlockFieldValue } from './answer';
import type { ControlFeedback } from './useBlockDelivery';

export type Chosen = ReadonlyMap<string, string | null>;
export type Notes = ReadonlyMap<string, string>;
export type NodeProps = { props: BlockValue };

export type FormState = {
  values: Record<string, UiBlockFieldValue>;
  setValue: (name: string, value: UiBlockFieldValue) => void;
  press: (button: string, value?: string) => void;
  disabled: boolean;
  readOnly: boolean;
  feedback: (control: string) => ControlFeedback;
  chosen: Chosen;
  folds: boolean;
  titles: ReadonlySet<string>;
  notes: Notes;
  setNote: (decision: string, note: string) => void;
  answerWithNote: (decision: string) => void;
  reopen: (decision: string) => void;
  fieldNotes: Notes;
  setFieldNote: (name: string, note: string) => void;
};

export const buttonControl = (decision: string) => `button:${decision}`;
export const noteControl = (decision: string) => `note:${decision}`;

export const FormContext = React.createContext<FormState>({
  values: {},
  setValue: () => {},
  press: () => {},
  disabled: true,
  readOnly: true,
  feedback: () => null,
  chosen: new Map(),
  folds: false,
  titles: new Set(),
  notes: new Map(),
  setNote: () => {},
  answerWithNote: () => {},
  reopen: () => {},
  fieldNotes: new Map(),
  setFieldNote: () => {},
});

export function useBlockProps<S extends z.ZodType>(schema: S, props: BlockValue): z.infer<S> | null {
  const parsed = schema.safeParse(props);
  const last = React.useRef<z.infer<S> | null>(null);
  if (parsed.success) last.current = parsed.data;
  return last.current;
}
