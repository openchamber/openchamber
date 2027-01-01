
import { type FormValues, valueOf } from './formCardState';
import type { FormField } from '@/lib/opencode/model';
import { formAnswerableSchema } from '@/lib/opencode/session-status';
import { getRuntimeKey } from '@/lib/runtime-switch';

export type FormDraftScope = {
  runtimeKey: string;
  directory: string;
  sessionID: string;
  formID: string;
};

export type FormDraft = {
  fieldsSignature: string;
  values: FormValues;
  step: number;
};

const formDrafts = new Map<string, FormDraft>();
const MAX_FORM_DRAFTS = 50;
const draftListeners = new Map<string, Set<() => void>>();

const scopeKey = (scope: FormDraftScope): string =>
  [scope.runtimeKey, scope.directory, scope.sessionID, scope.formID].join('\u0000');

export function formDraftScope(form: { id: string; sessionID: string }, directory?: string, runtimeKey: string = getRuntimeKey()): FormDraftScope {
  return {
    runtimeKey,
    directory: directory ?? '',
    sessionID: form.sessionID,
    formID: form.id,
  };
}

export const formSignatureOf = ({ title, fields }: { title?: string; fields?: readonly FormField[] }): string => (
  JSON.stringify([title, formAnswerableSchema.parse({ fields }).fields ?? fields])
);

export function loadFormDraft(scope: FormDraftScope): FormDraft | null {
  const draft = formDrafts.get(scopeKey(scope));
  return draft ?? null;
}

export function saveFormDraft(scope: FormDraftScope, draft: FormDraft): void {
  const key = scopeKey(scope);
  const previous = formDrafts.get(key);
  formDrafts.delete(key);
  formDrafts.set(key, draft);
  if (formDrafts.size > MAX_FORM_DRAFTS) {
    const oldest = formDrafts.keys().next().value;
    if (oldest !== undefined) formDrafts.delete(oldest);
  }
  const sameAnswers = previous?.fieldsSignature === draft.fieldsSignature && JSON.stringify(previous.values) === JSON.stringify(draft.values);
  if (!sameAnswers) draftListeners.get(key)?.forEach((listener) => listener());
}

export type FormDraftTarget = { scope: FormDraftScope; fieldsSignature: string; values: FormValues };

export function holdFormDraft({ scope, fieldsSignature, values }: FormDraftTarget): void {
  if (loadFormDraft(scope)?.fieldsSignature !== fieldsSignature) saveFormDraft(scope, { fieldsSignature, values, step: 0 });
}

export function patchFormDraft(
  { scope, fieldsSignature }: FormDraftTarget,
  fieldKey: string,
  patch: (value: FormValues[string]) => Partial<FormValues[string]>,
): void {
  const draft = loadFormDraft(scope);
  if (draft?.fieldsSignature !== fieldsSignature) return;
  const value = valueOf(draft.values, fieldKey);
  saveFormDraft(scope, { ...draft, values: { ...draft.values, [fieldKey]: { ...value, ...patch(value) } } });
}

export function subscribeFormDraft(scope: FormDraftScope, listener: () => void): () => void {
  const key = scopeKey(scope);
  const listeners = draftListeners.get(key) ?? new Set();
  draftListeners.set(key, listeners.add(listener));
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) draftListeners.delete(key);
  };
}

export function dropFormDraft(scope: FormDraftScope, signature: string): void {
  if (loadFormDraft(scope)?.fieldsSignature === signature) formDrafts.delete(scopeKey(scope));
}

export function dropFormDraftsForRequest(runtimeKey: string, sessionID: string, formID: string): void {
  for (const key of [...formDrafts.keys()]) {
    const [draftRuntimeKey, , draftSessionID, draftFormID] = key.split('\u0000');
    if (draftRuntimeKey === runtimeKey && draftSessionID === sessionID && draftFormID === formID) formDrafts.delete(key);
  }
}

export function resetFormDrafts(): void {
  formDrafts.clear();
}
