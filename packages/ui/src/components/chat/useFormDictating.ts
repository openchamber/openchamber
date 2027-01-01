import { useFieldDictationStore } from '@/lib/dictation/fieldDictation';
import type { FormDraftTarget } from './formDrafts';

export const answerDictationKey = ({ scope, fieldsSignature }: FormDraftTarget, fieldKey: string): string => `form-answer:${scope.runtimeKey}:${scope.sessionID}:${scope.formID}:${fieldsSignature}:${fieldKey}`;

export const useFormDictating = (draft: FormDraftTarget | null): boolean => {
    const formKey = draft && answerDictationKey(draft, '');
    return useFieldDictationStore((state) => formKey !== null && state.recordings.some((recording) => (
        recording.fieldKey.startsWith(formKey) && recording.view.status !== 'failed'
    )));
};
