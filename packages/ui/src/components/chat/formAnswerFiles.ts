import type { FormField, FormValue } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import { assignFileAttachmentFilenames } from '@/lib/attachmentIdentity';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { prepareAttachmentFile, savedFileNoteText } from '@/sync/attachment-files';
import { MAX_SAVED_ATTACHMENT_BYTES } from '@/sync/input-store';
import { assignImageAttachmentFilenames, renameFileForAttachmentCitation } from './attachmentCitations';
import { type FormAnswerFile, type FormValues, buildFormAnswer, takesOwnAnswer, valueOf, visibleFields } from './formCardState';

const SAVED_DETAIL = 'The user attached this file to the answer. Open it with your tools.';

export class FormFileSaveError extends Error {
    readonly filenames: string[];

    constructor(filenames: string[]) {
        super(`Could not save ${filenames.join(', ')}`);
        this.name = 'FormFileSaveError';
        this.filenames = filenames;
    }
}

export type PreparedFormFiles = { files: File[]; tooLarge: string[]; unreadable: string[] };

export async function prepareFormFiles(picked: readonly File[]): Promise<PreparedFormFiles> {
    const result: PreparedFormFiles = { files: [], tooLarge: [], unreadable: [] };
    for (const original of picked) {
        if (original.size > MAX_SAVED_ATTACHMENT_BYTES) {
            result.tooLarge.push(original.name);
            continue;
        }
        let file = original;
        if (/^image\/hei[cf]$/i.test(original.type) || /\.hei[cf]$/i.test(original.name)) {
            const converted = await Promise.resolve(prepareAttachmentFile(original)).catch(() => undefined);
            if (!converted) {
                result.unreadable.push(original.name);
                continue;
            }
            file = converted.file;
        }
        result.files.push(file);
    }
    return result;
}

const savedPathSafe = (name: string): string => name.replace(/[\\<>:"|?*]/g, '_');

export const withFormFiles = (current: readonly FormAnswerFile[], added: readonly File[]): FormAnswerFile[] => {
    const files = [...current];
    for (const file of added) {
        const assignNames = file.type.startsWith('image/') ? assignImageAttachmentFilenames : assignFileAttachmentFilenames;
        const [name] = assignNames([{ name: savedPathSafe(file.name), type: file.type }], files.map((entry) => entry.name));
        files.push({ id: crypto.randomUUID(), name, file: renameFileForAttachmentCitation(file, name) });
    }
    return files;
};

export async function saveFormAnswer(
    fields: readonly FormField[],
    values: FormValues,
    directory: string | undefined,
): Promise<Record<string, FormValue>> {
    const noted = { ...values };
    const failed: string[] = [];
    const isCurrentRuntime = captureRuntimeInstance();
    for (const field of visibleFields(fields, values)) {
        const value = valueOf(values, field.key);
        if (!takesOwnAnswer(field, value) || !value.files?.length) continue;
        const saved = await opencodeClient.writeOpenCodeTempFiles(
            directory,
            value.files.map(({ name, file }) => ({ filename: name, bytes: file })),
            { isCurrentRuntime },
        );
        failed.push(...saved.flatMap((result) => ('error' in result ? [result.filename] : [])));
        const notes = saved.flatMap((result) => ('path' in result ? [savedFileNoteText(result.filename, result.path, SAVED_DETAIL).trim()] : []));
        noted[field.key] = { ...value, files: [], text: [value.text.trim(), ...notes].filter(Boolean).join('\n\n') };
    }
    if (failed.length > 0) throw new FormFileSaveError(failed);
    return buildFormAnswer(fields, noted);
}
