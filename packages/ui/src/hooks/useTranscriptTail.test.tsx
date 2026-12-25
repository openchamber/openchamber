import { afterAll, expect, test } from 'bun:test';
import { Activity, act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Message, Part } from '@/lib/opencode/model';

const dom = installDom(() => new Promise<Response>(() => {}));
const { SyncProvider } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { catchUpTranscript, followTranscript } = await import('@/sync/transcript-tail');
const { IslandHub } = await import('@/components/chat/engine/native/islandHub');
const { createLiveTailStore } = await import('@/components/chat/timeline/liveTailStore');
const { useTranscriptTail } = await import('./useTranscriptTail');
afterAll(() => dom.restore());

const sdk = OpenCode.make({ baseUrl: 'http://tail.test', fetch: () => new Promise<Response>(() => undefined) });
const reply: Message = { id: 'reply', sessionID: 'chat', role: 'assistant', agent: 'build', providerID: 'mock', modelID: 'mock', time: { created: 1 } };
const text = (value: string): Part => ({ id: 'text', sessionID: 'chat', messageID: 'reply', type: 'text', text: value, time: { start: 1 } });
const receive = (messages: Message[], parts: Part[]) => getSyncChildStores().ensureChild('/repo').setState({ message: { chat: messages }, part: { reply: parts } });

test('a chat takes in the text received since it was drawn and refuses what needs new rows', async () => {
    const hub = new IslandHub();
    const liveTail = createLiveTailStore();
    const drawn: string[] = [];
    liveTail.subscribe(() => {
        const entry = liveTail.get();
        const part = entry?.kind === 'ungrouped' ? entry.message.parts[0] : undefined;
        if (part?.type === 'text') drawn.push(part.text);
    });
    const Transcript = () => {
        const message = { info: reply, parts: [text('One')] };
        useTranscriptTail({
            enabled: true, sessionId: 'chat', directory: '/repo', messages: [message], showTurnChangedFiles: false, liveTail, hub,
            entry: { kind: 'ungrouped', key: 'msg:reply', message, isFirstRow: true },
        });
        return null;
    };
    const root = createRoot(document.createElement('div'));
    const draw = () => act(async () => root.render(<SyncProvider sdk={sdk} directory="/repo"><Transcript /></SyncProvider>));
    await draw();
    receive([reply], [text('One')]);
    await draw();
    expect(catchUpTranscript('chat')).toBe(true);
    expect(drawn).toEqual([]);

    const release = followTranscript('chat', () => {});
    receive([reply], [text('One two')]);
    expect(catchUpTranscript('chat')).toBe(true);
    expect(drawn).toEqual(['One two']);
    release();

    receive([reply], [text('One two'), { ...text('Three'), id: 'second' }]);
    expect(catchUpTranscript('chat')).toBe(false);
    receive([reply, { ...reply, id: 'next' }], [text('One two')]);
    expect(catchUpTranscript('chat')).toBe(false);

    await act(async () => root.unmount());
    expect(catchUpTranscript('chat')).toBe(false);
});

test('rows a hidden chat has rendered but not drawn yet do not count as shown', async () => {
    const hub = new IslandHub();
    const liveTail = createLiveTailStore();
    const drawn: string[] = [];
    liveTail.subscribe(() => {
        const entry = liveTail.get();
        const part = entry?.kind === 'ungrouped' ? entry.message.parts[0] : undefined;
        if (part?.type === 'text') drawn.push(part.text);
    });
    let rowsDrawn = () => {};
    const Transcript = ({ revision }: { revision: number }) => {
        const message = { info: reply, parts: [text(`Revision ${revision}`)] };
        rowsDrawn = useTranscriptTail({
            enabled: true, sessionId: 'chat', directory: '/repo', messages: [message], showTurnChangedFiles: false, liveTail, hub,
            entry: { kind: 'ungrouped', key: 'msg:reply', message, isFirstRow: true },
        });
        return null;
    };
    const root = createRoot(document.createElement('div'));
    const draw = (revision: number, hidden: boolean) => act(async () => root.render(
        <SyncProvider sdk={sdk} directory="/repo"><Activity mode={hidden ? 'hidden' : 'visible'}><Transcript revision={revision} /></Activity></SyncProvider>,
    ));
    await draw(0, false);
    receive([reply], [text('One')]);
    await draw(1, false);
    await draw(2, true);

    receive([reply], [text('One two')]);
    await draw(3, true);
    expect(catchUpTranscript('chat')).toBe(true);
    expect(drawn).toEqual(['One two']);

    receive([reply], [text('One two'), { ...text('Three'), id: 'second' }]);
    await draw(4, true);
    expect(catchUpTranscript('chat')).toBe(false);
    rowsDrawn();
    expect(catchUpTranscript('chat')).toBe(true);
    await act(async () => root.unmount());
});
