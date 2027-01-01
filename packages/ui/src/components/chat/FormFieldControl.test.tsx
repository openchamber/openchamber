import { afterEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost' });
Object.assign(globalThis, {
    window: browser,
    document: browser.document,
    navigator: browser.navigator,
    location: browser.location,
    localStorage: browser.localStorage,
    Element: browser.Element,
    Node: browser.Node,
    HTMLElement: browser.HTMLElement,
    HTMLTextAreaElement: browser.HTMLTextAreaElement,
    Event: browser.Event,
    CustomEvent: browser.CustomEvent,
    MutationObserver: browser.MutationObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame,
    cancelAnimationFrame: browser.cancelAnimationFrame,
    IS_REACT_ACT_ENVIRONMENT: true,
});

globalThis.fetch = Object.assign(async () => Response.json({}), globalThis.fetch);

const React = await import('react');
const { act } = React;
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { FormFieldControl } = await import('./FormFieldControl');
const { fieldAnswer, initialFormValues, valueOf } = await import('./formCardState');
const { formDraftScope, loadFormDraft, resetFormDrafts, subscribeFormDraft } = await import('./formDrafts');
const { useFieldDictationStore } = await import('@/lib/dictation/fieldDictation');
const { answerDictationKey } = await import('./useFormDictating');
import type { AnswerableField } from './formCardState';
import type { FormField } from '@opencode/client';

const container = document.createElement('div');
document.body.append(container);
let root = createRoot(container);

afterEach(async () => {
    await act(() => root.unmount());
    root = createRoot(container);
});

// happy-dom has no layout. Model a border-box textarea: scrollHeight includes
// padding and is at least clientHeight, but excludes the two 1px borders.
// This is the browser contract the old sizing effect fed back into itself.
function installGeometry(textarea: HTMLTextAreaElement) {
    let reads = 0;
    Object.defineProperties(textarea, {
        offsetHeight: { get: () => Math.max(10, Number.parseFloat(textarea.style.height) || 0) },
        clientHeight: { get: () => Math.max(8, textarea.offsetHeight - 2) },
        scrollHeight: { configurable: true, get: () => {
            reads += 1;
            return Math.max(textarea.clientHeight, textarea.value.split('\n').length * 20 + 8);
        } },
    });
    return () => reads;
}

async function enterText(textarea: HTMLTextAreaElement, text: string) {
    await act(() => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, text);
        textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
}

async function mountField(custom: boolean) {
    const field = {
        key: 'answer', type: 'string', title: 'Answer',
        custom,
        options: custom ? [{ label: 'Preset', value: 'preset' }] : undefined,
    } satisfies FormField;
    function Form() {
        const [values, setValues] = React.useState(() => initialFormValues([field]));
        return <I18nProvider><FormFieldControl
            field={field} values={values} missing={[]} showErrors={false} isResponding={false}
            updateValue={(key, patch) => setValues((previous) => ({ ...previous, [key]: { ...valueOf(previous, key), ...patch } }))}
            onTextKeyDown={() => {}}
        /><output>{fieldAnswer(field, values)}</output></I18nProvider>;
    }
    await act(() => root.render(<Form />));
    if (custom) {
        const other = [...container.querySelectorAll('button')].find((button) => button.textContent?.includes('Other'));
        if (!other) throw new Error('Custom answer option missing');
        await act(() => other.click());
    }
    const textarea = container.querySelector('textarea');
    if (!textarea) throw new Error('Answer textarea missing');
    return textarea;
}

describe('question options', () => {
    async function mountChoice(field: AnswerableField) {
        function Form() {
            const [values, setValues] = React.useState(() => initialFormValues([field]));
            const answer = fieldAnswer(field, values);
            return <I18nProvider><FormFieldControl
                field={field} values={values} missing={[]} showErrors={false} isResponding={false}
                updateValue={(key, patch) => setValues((previous) => ({ ...previous, [key]: { ...valueOf(previous, key), ...patch } }))}
                onTextKeyDown={() => {}}
            /><output>{answer === undefined ? 'none' : JSON.stringify(answer)}</output></I18nProvider>;
        }
        await act(() => root.render(<Form />));
    }
    const row = (label: string) => [...container.querySelectorAll('button')].find((button) => button.textContent === label);
    const answer = () => container.querySelector('output')?.textContent;

    test('a second press clears a single choice, a default one too, and leaves "Other" for a typed answer', async () => {
        await mountChoice({
            key: 'scope', type: 'string', title: 'Scope', custom: true, default: 'api',
            options: [{ label: 'API', value: 'api' }, { label: 'Links', value: 'links' }],
        });
        expect(answer()).toBe('"api"');
        expect(row('API')?.getAttribute('aria-pressed')).toBe('true');
        await act(() => row('API')?.click());
        expect(answer()).toBe('none');
        expect(row('API')?.getAttribute('aria-pressed')).toBe('false');
        // The radio mark is a toggle too: pressing it twice picks and clears.
        const mark = row('Links')?.querySelector<HTMLElement>('.oc-control-choice');
        await act(() => mark?.click());
        expect(answer()).toBe('"links"');
        await act(() => mark?.click());
        expect(answer()).toBe('none');
        await act(() => row('Other')?.click());
        const textarea = container.querySelector('textarea');
        if (!textarea) throw new Error('Answer textarea missing');
        await enterText(textarea, 'neither');
        expect(answer()).toBe('"neither"');
    });

    test('a multiple choice still toggles each option', async () => {
        await mountChoice({
            key: 'checks', type: 'multiselect', title: 'Checks',
            options: [{ label: 'Lint', value: 'lint' }, { label: 'Types', value: 'types' }],
        });
        await act(() => row('Lint')?.click());
        await act(() => row('Types')?.click());
        await act(() => row('Lint')?.click());
        expect(answer()).toBe('["types"]');
    });
});

describe('pictures in a typed answer', () => {
    const field = { key: 'answer', type: 'string', title: 'Answer' } satisfies FormField;
    const scope = formDraftScope({ id: 'frm_paste', sessionID: 'ses_paste' }, '/repo');
    const paste = (textarea: HTMLTextAreaElement, files: File[]) => {
        const event = new Event('paste', { bubbles: true, cancelable: true });
        Object.assign(event, { clipboardData: { files, items: [] } });
        textarea.dispatchEvent(event);
        return event.defaultPrevented;
    };

    test('a pasted picture is kept in the draft and can be removed; pasted text stays with the browser', async () => {
        resetFormDrafts();
        function Form() {
            const [values, setValues] = React.useState(() => initialFormValues([field]));
            React.useEffect(() => subscribeFormDraft(scope, () => setValues(loadFormDraft(scope)?.values ?? {})), []);
            return <I18nProvider><FormFieldControl
                field={field} values={values} missing={[]} showErrors={false} isResponding={false}
                draft={{ scope, fieldsSignature: 'signature', values }} updateValue={() => {}} onTextKeyDown={() => {}}
            /></I18nProvider>;
        }
        await act(() => root.render(<Form />));
        const textarea = container.querySelector('textarea');
        if (!textarea) throw new Error('Answer textarea missing');
        expect(paste(textarea, [])).toBe(false);

        const kept = new Promise<void>((resolve) => { const stop = subscribeFormDraft(scope, () => {
            if (!valueOf(loadFormDraft(scope)?.values ?? {}, 'answer').files?.length) return;
            stop();
            resolve();
        }); });
        await act(async () => {
            expect(paste(textarea, [new File(['png'], 'sketch.png', { type: 'image/png' })])).toBe(true);
            await kept;
        });
        const picture = container.querySelector('img');
        expect(picture?.alt).toBe(valueOf(loadFormDraft(scope)?.values ?? {}, 'answer').files?.[0]?.name);
        await act(() => picture?.parentElement?.querySelector('button')?.click());
        expect(container.querySelector('img')).toBeNull();
        expect(valueOf(loadFormDraft(scope)?.values ?? {}, 'answer').files).toEqual([]);
    });

    test('a recording is finished when its field gives way to an option, to another question or to a changed form', async () => {
        const finished: string[] = [];
        let draft = { scope, fieldsSignature: 'signature', values: {} };
        const record = (key: string) => useFieldDictationStore.setState({ recordings: [{
            id: 1, fieldKey: answerDictationKey(draft, key), panelKey: answerDictationKey(draft, key), insert: () => {},
            view: { status: 'recording', duration: 1, error: null, errorReason: null, partialTranscript: '' },
            actions: {
                startDictation: async () => {}, confirmDictation: async () => { finished.push(key); return null; }, cancelDictation: async () => {},
                retryFailedDictation: async () => null, acceptPartialTranscript: () => '', discardFailedDictation: () => {}, subscribeLevel: () => () => {},
            },
        }] });
        const show = (key: string, custom: boolean) => act(async () => root.render(<I18nProvider><FormFieldControl
            field={{ ...field, key, custom: true, options: [{ label: 'Preset', value: 'preset' }] }}
            values={{ [key]: { ...valueOf({}, key), custom } }} missing={[]} showErrors={false} isResponding={false}
            draft={draft} updateValue={() => {}} onTextKeyDown={() => {}}
        /></I18nProvider>));
        await show('first', true);
        await act(async () => record('first'));
        expect(finished).toEqual([]);
        await show('second', true);
        expect(finished).toEqual(['first']);
        await act(async () => record('second'));
        await show('second', false);
        expect(finished).toEqual(['first', 'second']);
        await show('third', true);
        await act(async () => record('third'));
        draft = { ...draft, fieldsSignature: 'changed' };
        await show('third', true);
        expect(finished).toEqual(['first', 'second', 'third']);
        useFieldDictationStore.setState({ recordings: [] });
    });
});

describe('form answer textarea sizing', () => {
    for (const custom of [false, true]) {
        test(`long answer can be cleared and typed again (${custom ? 'custom' : 'plain'})`, async () => {
            const textarea = await mountField(custom);
            const readCount = installGeometry(textarea);
            await enterText(textarea, 'Long answer\n'.repeat(20));
            expect(textarea.style.height).toBe('200px');
            expect(textarea.style.overflowY).toBe('auto');
            const beforeDeletion = readCount();

            await enterText(textarea, '');

            expect(container.contains(textarea)).toBe(true);
            expect(textarea.value).toBe('');
            expect(textarea.style.height).toBe('40px');
            expect(textarea.style.overflowY).toBe('hidden');
            expect(readCount() - beforeDeletion).toBeLessThan(5);
            await enterText(textarea, 'A revised answer');
            expect(textarea.value).toBe('A revised answer');
            expect(container.querySelector('output')?.textContent).toBe('A revised answer');
        });
    }

    test('measuring an edit at the cap preserves the scrolling parent', async () => {
        const textarea = await mountField(false);
        installGeometry(textarea);
        const parent = textarea.parentElement;
        if (!parent) throw new Error('Field wrapper missing');
        parent.style.minHeight = '12px';
        Object.defineProperty(parent, 'offsetHeight', {
            get: () => Math.max(textarea.offsetHeight + 24, Number.parseFloat(parent.style.minHeight) || 0),
        });
        const scrollHeight = Object.getOwnPropertyDescriptor(textarea, 'scrollHeight')?.get;
        Object.defineProperty(textarea, 'scrollHeight', { get: () => {
            // A layout read clamps a short scrolling parent's offset when its
            // content temporarily collapses. Reserving the wrapper prevents it.
            parent.scrollTop = Math.min(parent.scrollTop, Math.max(0, parent.offsetHeight - 120));
            return scrollHeight?.call(textarea);
        } });
        await enterText(textarea, 'Long answer\n'.repeat(20));
        parent.scrollTop = 104;
        await enterText(textarea, `${textarea.value}x`);
        expect(parent.scrollTop).toBe(104);
        expect(parent.style.minHeight).toBe('12px');
        await enterText(textarea, 'Short answer');
        expect(textarea.style.height).toBe('40px');
        expect(parent.style.minHeight).toBe('12px');
    });
});
