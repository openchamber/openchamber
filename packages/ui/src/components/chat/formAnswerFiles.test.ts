import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type { FormField } from '@opencode/client';
import { opencodeClient } from '@/lib/opencode/client';
import { MAX_SAVED_ATTACHMENT_BYTES } from '@/sync/input-store';
import { FormFileSaveError, prepareFormFiles, saveFormAnswer, withFormFiles } from './formAnswerFiles';
import { type FormValues, initialFormValues, isFieldAnswered, valueOf } from './formCardState';

const restores: Array<() => void> = [];
afterEach(() => restores.splice(0).forEach((restore) => restore()));

const mockWrite = (failing: readonly string[] = []) => {
    const write = spyOn(opencodeClient, 'writeOpenCodeTempFiles').mockImplementation(async (_directory, files) => files.map(({ filename }) => (
        failing.includes(filename) ? { filename, error: new Error('disk full') } : { filename, path: `/tmp/opencode/openchamber/test/${filename}` }
    )));
    restores.push(() => write.mockRestore());
    return write;
};

const place = {
    key: 'place', type: 'string', title: 'Where does the button go?', required: true, custom: true,
    options: [{ label: 'Top', value: 'top' }, { label: 'Bottom', value: 'bottom' }],
} satisfies FormField;
const checks = { ...place, key: 'checks', type: 'multiselect' } satisfies FormField;
const png = (name: string) => new File(['png-bytes'], name, { type: 'image/png' });
const answered = async (field: typeof place | typeof checks, patch: Partial<FormValues[string]>, picked: File[]) => {
    const values = initialFormValues([field]);
    const files = withFormFiles([], (await prepareFormFiles(picked)).files);
    return { ...values, [field.key]: { ...valueOf(values, field.key), ...patch, files } };
};

describe('files in a form answer', () => {
    test('a typed answer reaches the agent with the path its file was saved to', async () => {
        const write = mockWrite();
        const answer = await saveFormAnswer([place], await answered(place, { custom: true, text: 'Where I circled it' }, [png('sketch.png')]), '/repo');
        expect(write.mock.calls[0]?.[0]).toBe('/repo');
        const [words, , note] = String(answer.place).split('\n');
        expect(words).toBe('Where I circled it');
        expect(note).toContain('[sketch.png](/tmp/opencode/openchamber/test/sketch.png)');
    });

    test('a file alone answers a required field, and joins the choices of a multiple choice', async () => {
        mockWrite();
        const single = await answered(place, { custom: true }, [png('sketch.png')]);
        expect(isFieldAnswered(place, single)).toBe(true);
        expect((await saveFormAnswer([place], single, '/repo')).place).toContain('/test/sketch.png');
        const { checks: chosen } = await saveFormAnswer([checks], await answered(checks, { custom: true, selected: ['top'] }, [png('sketch.png')]), '/repo');
        if (!Array.isArray(chosen)) throw new Error('A multiple choice answers with a list');
        expect(chosen[0]).toBe('top');
        expect(chosen[1]).toContain('/test/sketch.png');
    });

    test('one file that could not be saved sends nothing and names it', async () => {
        mockWrite(['b.png']);
        const values = await answered(place, { custom: true, text: 'Both' }, [png('a.png'), png('b.png')]);
        const sending = saveFormAnswer([place], values, '/repo');
        await expect(sending).rejects.toBeInstanceOf(FormFileSaveError);
        await expect(sending).rejects.toThrow('Could not save b.png');
        expect(valueOf(values, 'place').files).toHaveLength(2);
    });

    test('a file left behind by a switch to a listed option is not uploaded', async () => {
        const write = mockWrite();
        const answer = await saveFormAnswer([place], await answered(place, { custom: false, selected: ['top'] }, [png('sketch.png')]), '/repo');
        expect(answer).toEqual({ place: 'top' });
        expect(write).not.toHaveBeenCalled();
    });

    test('a file over the limit is refused by name', async () => {
        const large = png('large.png');
        Object.defineProperty(large, 'size', { value: MAX_SAVED_ATTACHMENT_BYTES + 1 });
        const prepared = await prepareFormFiles([png('small.png'), large]);
        expect(prepared.files.map((file) => file.name)).toEqual(['small.png']);
        expect(prepared.tooLarge).toEqual(['large.png']);
    });

    test('files that share a name are saved to paths of their own, picked together or one after the other', async () => {
        const write = mockWrite();
        const text = (name: string, content: string) => new File([content], name, { type: 'text/plain' });
        const first = withFormFiles([], [text('notes.txt', 'one'), png('image.png'), text('a?.txt', 'three')]);
        const files = withFormFiles(first, [text('Notes.txt', 'four'), png('image.png'), text('a*.txt', 'six'), text('image.png', 'seven')]);
        const values = initialFormValues([place]);
        const answer = await saveFormAnswer([place], { ...values, place: { ...valueOf(values, 'place'), custom: true, files } }, '/repo');
        const names = write.mock.calls[0]?.[1].map(({ filename }) => filename.toLowerCase()) ?? [];
        expect(new Set(names).size).toBe(7);
        expect(/[\\/<>:"|?*]/.test(names.join(''))).toBe(false);
        for (const { name, file } of files) {
            expect(file.name).toBe(name);
            expect(answer.place).toContain(`/test/${name})`);
        }
    });
});
