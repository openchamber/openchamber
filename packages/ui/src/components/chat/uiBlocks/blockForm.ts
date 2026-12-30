import React from 'react';
import type { z } from 'zod';
import type { BlockValue } from './catalog';
import type { UiBlockAnswer, UiBlockAnswerData, UiBlockFieldValue, UiBlockReplyAnswerData } from './answer';
import type { ControlFeedback } from './useBlockDelivery';

export type Chosen = ReadonlyMap<string, string | null>;
export type Notes = ReadonlyMap<string, string>;
export type NodeProps = { props: BlockValue };

export type UiBlockHost =
  | { kind: 'page'; submit: ((answer: UiBlockAnswer) => Promise<void>) | null; answered: UiBlockAnswerData | null; withdrawn?: boolean }
  | {
    kind: 'reply';
    submit: ((answer: UiBlockReplyAnswerData, text: string) => Promise<void>) | null;
    answered: UiBlockReplyAnswerData | null;
  };

export const noHost: UiBlockHost = { kind: 'reply', submit: null, answered: null };

export const chosenFrom = (host: UiBlockHost): Chosen => {
  if (!host.answered) return new Map();
  if (host.kind === 'page') return host.answered.button === undefined ? new Map() : new Map([[host.answered.value ?? '', host.answered.button]]);
  return new Map(host.answered.picks.map((pick) => [pick.value ?? '', pick.button ?? null]));
};

export const notesFrom = (host: UiBlockHost): Notes => (host.kind === 'reply' && host.answered
  ? new Map(host.answered.picks.flatMap((pick) => (pick.note ? [[pick.value ?? '', pick.note]] : [])))
  : new Map());

export const fieldNotesFrom = (host: UiBlockHost): Notes => new Map(Object.entries(host.answered?.notes ?? {}));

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
