import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'bun:test';
import { plugin } from 'bun';
import { pathToFileURL } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { I18nProvider } from '@/lib/i18n';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { SyncProvider } from '@/sync/sync-context';
import type { Part, ToolPart } from '@/lib/opencode/model';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
    window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
    Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
    customElements: browser.customElements,
    Event: browser.Event, CustomEvent: browser.CustomEvent, MouseEvent: browser.MouseEvent,
    MutationObserver: browser.MutationObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
    ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
});

plugin({
    name: 'question-tool-content-worker-url',
    setup(build) {
        build.onLoad({ filter: /markdown-shiki\.worker\.ts\?worker&url$/ }, ({ path }) => ({
            contents: `export default ${JSON.stringify(pathToFileURL(path.split('?')[0]).href)};`,
            loader: 'js',
        }));
    },
});

const { QuestionTurnHeader } = await import('./QuestionTurnHeader');
const { questionSentence } = await import('../lib/questionEntries');
const { useUIStore } = await import('@/stores/useUIStore');
const { isQuestionOpen, writeQuestionOpen } = await import('../lib/questionExpandedState');

const unavailable = (): never => { throw new Error('Question rendering must not call runtime APIs'); };
const runtimeApis: RuntimeAPIs = {
    runtime: { platform: 'web', isDesktop: false, isVSCode: false },
    get terminal() { return unavailable(); },
    get git() { return unavailable(); },
    get files() { return unavailable(); },
    get settings() { return unavailable(); },
    get permissions() { return unavailable(); },
    get notifications() { return unavailable(); },
    get sourceControl() { return unavailable(); },
};
const sdk = OpenCode.make({ baseUrl: 'http://localhost', fetch: async () => Response.json([]) });

const ask = (questions: { question: string; answer: string }[], id = 'ask', multiple = false): ToolPart => ({
    type: 'tool', tool: 'question', id, callID: id, sessionID: 'session', messageID: 'msg_assistant',
    state: {
        status: 'completed',
        input: { questions: questions.map(({ question }, index) => ({ question, header: `H${index}`, multiple, options: [{ label: 'Yes' }, { label: 'No' }] })) },
        output: `User has answered your questions: ${questions.map(({ question, answer }) => `"${question}"="${answer}"`).join(', ')}. You can now continue with the user's answers in mind.`,
        metadata: {}, time: { start: 1, end: 2 },
    },
});

const wrap = (node: React.ReactNode) => (
    <RuntimeAPIContext.Provider value={runtimeApis}>
        <SyncProvider sdk={sdk} directory="">
            <I18nProvider>{node}</I18nProvider>
        </SyncProvider>
    </RuntimeAPIContext.Provider>
);
const wrapCard = (node: React.ReactNode) => (
    <RuntimeAPIContext.Provider value={runtimeApis}>
        <I18nProvider>{node}</I18nProvider>
    </RuntimeAPIContext.Provider>
);
const render = (node: React.ReactNode) => renderToStaticMarkup(wrap(node));
const text = (node: React.ReactNode) => {
    const container = browser.document.createElement('div');
    container.innerHTML = render(node);
    return container.textContent ?? '';
};

const card = (part: Part, open = false, placement: 'row' | 'preview' = 'row') => {
    writeQuestionOpen(part.id, open);
    return <QuestionTurnHeader part={part} messageId="msg_assistant" placement={placement} />;
};

test('the card shows the question and only the chosen answer, without the recommendation marker', () => {
    const content = text(card(ask([{ question: 'Ship it?', answer: 'Yes (Recommended)' }])));
    expect(content).toContain('Ship it?');
    expect(content).toContain('Yes');
    expect(content).not.toContain('(Recommended)');
    expect(content).not.toContain('No');
    const picks = text(card(ask([{ question: 'Ship where?', answer: 'Yes (Recommended), No' }], 'ask_picks', true)));
    expect(picks).toContain('Yes, No');
    expect(picks).not.toContain('(Recommended)');
});

const batch = () => ask([
    { question: 'Retry on timeout?', answer: 'Yes, retry once' },
    { question: 'Update the README?', answer: 'No' },
]);

test('collapsed, every question is the same two lines: the question, then its answer', () => {
    const one = text(card(ask([{ question: 'Retry on timeout?', answer: 'Yes, retry once' }])));
    const many = text(card(batch()));
    for (const content of [one, many]) {
        expect(content).toContain('Retry on timeout?');
        expect(content).toContain('Yes, retry once');
    }
    expect(many).toContain('Update the README?');
    expect(many).not.toContain('H0');
    expect(many).not.toContain('H1');
});

const mounted = async (run: (container: HTMLElement, mount: (node: React.ReactNode) => Promise<void>) => Promise<void>) => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    try {
        await run(container, async (node) => { await act(async () => root.render(wrap(node))); });
    } finally {
        await act(async () => root.unmount());
        container.remove();
    }
};
const click = async (element: Element | null | undefined) => {
    expect(element).toBeTruthy();
    await act(async () => { element?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
};
const buttonNamed = (container: HTMLElement, name: string) => [...container.querySelectorAll('button')].find((button) => button.textContent === name);
const optionMarks = (container: HTMLElement) => container.querySelectorAll('.rounded-full.border').length;

test('opened, every question lists its options, one question or many', async () => {
    await mounted(async (container, mount) => {
        await mount(card(batch(), true));
        expect(container.textContent).toContain('Retry on timeout?');
        expect(container.textContent).toContain('H0');
        expect(container.textContent).toContain('H1');
        expect(optionMarks(container)).toBe(5);
        expect(buttonNamed(container, 'Show options')).toBeUndefined();
    });
});

test('a collapsed card that hid rows shows them all again once opened', async () => {
    await mounted(async (container, mount) => {
        const part = ask([
            { question: 'First?', answer: 'Yes' },
            { question: 'Second?', answer: 'No' },
            { question: 'Third?', answer: 'Yes' },
        ], 'ask_hidden_rows');
        await mount(card(part));
        const rows = [...container.querySelectorAll<HTMLElement>('.space-y-2\\.5 > div')];
        expect(rows).toHaveLength(3);
        for (const row of rows) row.style.visibility = 'hidden';
        await act(async () => { writeQuestionOpen(part.id, true); });
        for (const row of rows) expect(row.style.visibility).toBe('');
    });
});

test('a pinned batch leaves a one-line bar of its answers once it scrolls away, and the bar opens the card under it', async () => {
    try {
        await mounted(async (container) => {
            container.setAttribute('data-scrollbar', 'chat');
            const row = document.createElement('div');
            container.appendChild(row);
            const rowRoot = createRoot(row);
            const part = batch();
            await act(async () => rowRoot.render(wrapCard(card(part))));
            await act(async () => { useUIStore.setState({ stickyUserHeader: true }); });
            expect(row.querySelector('[data-turn-sticky-header]')).toBeNull();
            // The surface stays solid behind the card's own height: its fade
            // sits in the row's bottom reserve, below the card.
            const surface = row.firstElementChild;
            expect(surface?.className).toContain('overflow-anchor:none');
            expect(surface?.className).toContain('pb-9');
            // The list pins the row and reports how far it moved it.
            row.style.setProperty('--sticky-row-offset', '600px');
            await act(async () => { row.dispatchEvent(new Event('stickyrowoffset', { bubbles: true })); });
            const bar = row.querySelector('[data-question-bar]');
            expect(bar?.hasAttribute('data-turn-sticky-header')).toBe(true);
            expect(bar?.textContent).toContain('2 answers');
            expect(bar?.textContent).toContain('Yes, retry once, No');
            const barButton = bar?.querySelector('button');
            expect(barButton?.getAttribute('aria-expanded')).toBe('false');
            await click(barButton);
            // The bar stays the control that was pressed, so the state it now
            // reports is the one it announced. The card opens in the row under
            // it, where the list measures it instead of clipping it.
            const openBar = row.querySelector('[data-question-bar]');
            expect(openBar?.querySelector('button')?.getAttribute('aria-expanded')).toBe('true');
            expect(row.textContent).toContain('Retry on timeout?');
            expect(document.activeElement).toBe(buttonNamed(row, 'Show less'));
            await click(buttonNamed(row, 'Show less'));
            const closedBar = row.querySelector('[data-question-bar]');
            expect(closedBar?.querySelector('button')?.getAttribute('aria-expanded')).toBe('false');
            expect(closedBar?.textContent).toContain('2 answers');
            expect(document.activeElement).toBe(closedBar?.querySelector('button'));
            // Back at its place, the bar goes.
            row.style.removeProperty('--sticky-row-offset');
            await act(async () => { row.dispatchEvent(new Event('stickyrowoffset', { bubbles: true })); });
            expect(row.querySelector('[data-question-bar]')).toBeNull();
            // Opened again while the row is back in place, closing goes to the
            // card's own toggle, because the bar it would return to is gone.
            row.style.setProperty('--sticky-row-offset', '600px');
            await act(async () => { row.dispatchEvent(new Event('stickyrowoffset', { bubbles: true })); });
            await click(row.querySelector('[data-question-bar] button'));
            row.style.removeProperty('--sticky-row-offset');
            await act(async () => { row.dispatchEvent(new Event('stickyrowoffset', { bubbles: true })); });
            expect(row.querySelector('[data-question-bar]')).not.toBeNull();
            await click(buttonNamed(row, 'Show less'));
            expect(row.querySelector('[data-question-bar]')).toBeNull();
            expect(document.activeElement).toBe(buttonNamed(row, 'Show more'));
            await act(async () => rowRoot.unmount());
        });
    } finally {
        useUIStore.setState({ stickyUserHeader: false });
    }
});

test('the card is a toggle that reports whether the options are open', () => {
    expect(render(card(ask([{ question: 'Ship it?', answer: 'Yes' }])))).toContain('aria-expanded="false"');
    expect(render(card(ask([{ question: 'Ship it?', answer: 'Yes' }]), true))).toContain('aria-expanded="true"');
});

test('the question sentence is the last one that asks, after any lead-in', () => {
    expect(questionSentence('src/fetch.ts sets TIMEOUT_MS = 5000. (Note: the file does not exist yet.) Should I change it, and how?'))
        .toBe('Should I change it, and how?');
    expect(questionSentence('Want me to send the reply?')).toBe('Want me to send the reply?');
    expect(questionSentence('Pick a colour')).toBe('Pick a colour');
});

test('opened, the card lists every option and marks the chosen one; a typed answer is one more marked row', () => {
    const chosen = render(card(ask([{ question: 'Ship it?', answer: 'No' }]), true));
    const chosenText = text(card(ask([{ question: 'Ship it?', answer: 'No' }]), true));
    expect(chosenText).toContain('Yes');
    expect(chosenText).toContain('No');
    expect(chosen.split('size-1.5 rounded-full').length - 1).toBe(1);
    const typed = text(card(ask([{ question: 'Ship it?', answer: 'Ship it on Friday' }]), true));
    expect(typed).toContain('Yes');
    expect(typed).toContain('Ship it on Friday');
    // A multi-select reply can pick an option and type another answer beside it.
    const both = render(card(ask([{ question: 'Ship where?', answer: 'Yes, staging first' }], 'ask_both', true), true));
    expect(both).toContain('staging first');
    expect(both.split('#oc-check').length - 1).toBe(2);
    expect(both).not.toContain('size-1.5 rounded-full');
});

test('a multi-select question marks its picks with checkboxes, a single-select one with dots', () => {
    const multiple = render(card(ask([{ question: 'Which ones?', answer: 'Yes' }], 'ask_multi', true), true));
    expect(multiple).toContain('rounded-[3px]');
    expect(multiple).not.toContain('rounded-full');
    const single = render(card(ask([{ question: 'Which one?', answer: 'Yes' }], 'ask_single'), true));
    expect(single).toContain('rounded-full');
    expect(single).not.toContain('rounded-[3px]');
});

const domOf = (node: React.ReactNode) => {
    const container = browser.document.createElement('div');
    container.innerHTML = render(node);
    return container;
};

test('every span that carries its own text direction aligns with the interface', () => {
    for (const open of [false, true]) {
        const markup = domOf(card(ask([{ question: 'Ship it?', answer: 'Not yet' }], `ask_dir_${open}`), open));
        const spans = [...markup.querySelectorAll('[dir="auto"]')];
        expect(spans.length).toBeGreaterThan(1);
        for (const span of spans) expect(span.classList.contains('oc-ui-start-align')).toBe(true);
    }
});

test('option text nobody chose reads at full muted strength, and the chosen one says so to a screen reader', () => {
    const open = render(card(ask([{ question: 'Ship it?', answer: 'No' }], 'ask_muted'), true));
    expect(open).not.toContain('text-foreground/50');
    expect(open).not.toContain('text-foreground/60');
    const hidden = [...domOf(card(ask([{ question: 'Ship it?', answer: 'No' }], 'ask_muted'), true)).querySelectorAll('.sr-only')]
        .map((element) => element.textContent);
    expect(hidden).toEqual(['Chosen']);
});

test('a question left blank in an answered call reads not answered, never the raw reply', () => {
    const content = text(card(ask([
        { question: 'Ship it?', answer: 'Yes' },
        { question: 'Tag the release?', answer: '' },
    ], 'ask_blank')));
    expect(content).toContain('Not answered');
    expect(content).not.toContain('User has answered');
    expect(content).not.toContain('Stopped before an answer');
});

test('the card is a part of its message, not the row: the row carries the message anchor', () => {
    const markup = render(card(ask([{ question: 'Ship it?', answer: 'Yes' }])));
    expect(markup).not.toContain('data-message-id=');
    expect(markup).toContain('data-question-turn-header');
});

test('a question row and a fold preview of the same part share one open state, which survives a remount', async () => {
    const part = ask([{ question: 'Ship the release?', answer: 'Yes' }], 'ask_shared');
    const row = () => <QuestionTurnHeader part={part} messageId="msg_assistant" placement="row" />;
    const preview = () => <QuestionTurnHeader part={part} messageId="msg_assistant" pinnable={false} placement="preview" />;
    await mounted(async (container, mount) => {
        await mount(<>{row()}{preview()}</>);
        expect(container.querySelectorAll('[aria-expanded="false"]').length).toBe(2);
        await click(buttonNamed(container, 'Show more'));
        expect(container.querySelectorAll('[aria-expanded="true"]').length).toBe(2);
    });
    await mounted(async (container, mount) => {
        await mount(row());
        expect(container.querySelector('[aria-expanded="true"]')).toBeTruthy();
    });
});

test('the card fits its content, aligns right and uses transcript typography', () => {
    const markup = render(card(ask([{ question: 'Ship it?', answer: 'Yes' }])));
    expect(markup).toContain('flex flex-col items-end');
    expect(markup).toContain('max-w-[85%]');
    expect(markup).toContain('typography-meta');
    expect(markup).toContain('typography-markdown');
    expect(markup).not.toContain('text-base');
    expect(markup).toContain('background-color:var(--chat-user-message-bg)');
    expect(markup).toContain('border-color:color-mix(in srgb, var(--primary) 45%, transparent)');
    expect(markup).toContain('color:var(--primary)');
    expect(markup).not.toContain('--status-warning');
    expect(markup).toContain('px-5 py-3 shadow-none border border-primary/5');
    expect(markup).toContain('border-end-end-radius:var(--radius-sm)');
    expect(markup).not.toContain('border-bottom-right-radius');
    expect(markup).toContain('data-question-card-bubble');
    expect(markup).toContain('data-context-icon="question"');
});

test('text is selectable and expansion uses the native message link instead of a clickable card', () => {
    const part = ask([{ question: 'Ship it?', answer: 'Yes' }]);
    const markup = render(card(part));
    expect(markup).toContain('select-text');
    expect(markup).not.toContain('role="button"');
    expect(markup).not.toContain('brightness-110');
    expect(text(card(part))).toContain('Show more');
    expect(text(card(part, true))).toContain('Show less');
    expect(markup).toContain('hover:underline');
});

test('native click parity: collapsed text opens, selected text does not, open text does not close, links toggle once', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const part = ask([{ question: 'Ship it?', answer: 'Yes' }], 'ask_parity');
    const isOpen = () => isQuestionOpen(part.id, false);
    const draw = async (open: boolean) => {
        await act(async () => root.render(wrap(card(part, open))));
    };
    const press = async (element: Element | null) => {
        await act(async () => { element?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    };
    const selection = () => window.getSelection();
    try {
        await draw(false);
        await press(container.querySelector('[title="Ship it?"]'));
        expect(isOpen()).toBe(true);

        await draw(false);
        const question = container.querySelector('[title="Ship it?"]');
        if (!question) throw new Error('Expected the question line');
        const range = document.createRange();
        range.selectNodeContents(question);
        selection()?.removeAllRanges();
        selection()?.addRange(range);
        await press(question);
        expect(isOpen()).toBe(false);
        expect(selection()?.toString()).toBe('Ship it?');
        selection()?.removeAllRanges();

        await draw(true);
        await press(container.querySelector('[title="Ship it?"]'));
        expect(isOpen()).toBe(true);
        await press(container.querySelector('button'));
        expect(isOpen()).toBe(false);

        await draw(false);
        await press(container.querySelector('button'));
        expect(isOpen()).toBe(true);
    } finally {
        selection()?.removeAllRanges();
        await act(async () => root.unmount());
        container.remove();
    }
});

const askedInput = { questions: [{ question: 'Ship it?', header: 'Ship', options: [{ label: 'Yes' }, { label: 'No' }] }] };
const callIn = (state: ToolPart['state']): ToolPart => ({
    type: 'tool', tool: 'question', id: 'ask', callID: 'ask', sessionID: 'session', messageID: 'msg_assistant', state,
});

test('a question without an answer keeps the card and says what happened', () => {
    const waiting = text(card(callIn({ status: 'running', input: askedInput, time: { start: 1 } })));
    expect(waiting).toContain('Ship it?');
    expect(waiting).toContain('Awaiting response');
    const dismissed = text(card(callIn({ status: 'error', input: askedInput, error: 'The user dismissed this question', errorType: 'QuestionRejectedError', time: { start: 1, end: 2 } })));
    expect(dismissed).toContain('Not answered');
    const stopped = text(card(callIn({ status: 'error', input: askedInput, error: 'All fibers interrupted without error', time: { start: 1, end: 2 } })));
    expect(stopped).toContain('Stopped before an answer');
    // A completed call was answered; when neither its recorded picks nor its reply can be read, the reply shows.
    const unreadable = text(card(callIn({ status: 'completed', input: askedInput, output: 'The user picked something.', metadata: {}, time: { start: 1, end: 2 } })));
    expect(unreadable).toContain('The user picked something.');
    expect(unreadable).not.toContain('Not answered');
    for (const markup of [waiting, dismissed, stopped]) expect(markup).toContain('Show more');
});

test('only an answered card sticks, and an unanswered one lists the options with none marked', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const mount = async (node: React.ReactNode) => { await act(async () => root.render(wrap(node))); return container.innerHTML; };
    const dismissed = callIn({ status: 'error', input: askedInput, error: 'The user dismissed this question', errorType: 'QuestionRejectedError', time: { start: 1, end: 2 } });
    useUIStore.setState({ stickyUserHeader: true });
    try {
        const sticky = await mount(card(ask([{ question: 'Ship it?', answer: 'Yes' }])));
        expect(sticky).toContain('data-turn-sticky-header');
        expect(await mount(card(dismissed))).not.toContain('data-turn-sticky-header');
        const open = await mount(card(dismissed, true));
        expect(container.textContent).toContain('Yes');
        expect(open.split('size-1.5 rounded-full').length - 1).toBe(0);
    } finally {
        useUIStore.setState({ stickyUserHeader: false });
        await act(async () => root.unmount());
        container.remove();
    }
});

test('with questions in the chat, a waiting question draws no card at its call; answered ones still do', async () => {
    const { FormDockModeContext } = await import('../formsInChat');
    const inChat = (node: React.ReactNode) => <FormDockModeContext.Provider value="in-chat">{node}</FormDockModeContext.Provider>;
    const waiting = callIn({ status: 'running', input: askedInput, time: { start: 1 } });
    expect(text(inChat(card(waiting)))).toBe('');
    expect(text(card(waiting))).toContain('Awaiting response');
    expect(text(inChat(card(ask([{ question: 'Ship it?', answer: 'Yes' }]))))).toContain('Yes');
});
