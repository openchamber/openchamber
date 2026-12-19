import { expect, test } from 'bun:test';
import type { LatestReplyRecord } from '@/lib/messages/latestReply';
import { leadConversation } from '@/lib/leadConversation';
import { ConversationSpeech, spokenText, visibleSpeech } from './conversationSpeech';

const sessionID = 'voice';
const time = { created: 1 };
const user: LatestReplyRecord = { info: { id: 'prompt', role: 'user', sessionID, time }, parts: [] };
const wake: LatestReplyRecord = {
    info: { id: 'wake', role: 'synthetic', sessionID, time, text: 'internal', metadata: { source: 'subagent' } }, parts: [],
};
function answer(id: string, finish?: 'stop' | 'tool-calls'): LatestReplyRecord {
    return {
        info: { id, role: 'assistant', sessionID, time: finish ? { created: 1, completed: 2 } : time,
            providerID: 'provider', modelID: 'model', agent: 'build', finish },
        parts: [{ type: 'text', id: `${id}:text:0`, sessionID, messageID: id, text: id }],
    };
}

test('starts at the live edge, reads sealed text once before a tool finishes and skips reasoning and logs', () => {
    const reader = new ConversationSpeech();
    const initial = [user, answer('old', 'stop')];
    expect(reader.observe(initial, false).updates).toEqual([]);
    const live = answer('progress');
    expect(reader.observe([...initial, live], false).updates).toEqual([]);
    const sealed = [
        { type: 'text' as const, id: 'progress:text:0', sessionID, messageID: 'progress', text: 'progress', time: { start: 1, end: 1 } },
        { type: 'reasoning' as const, id: 'thought', sessionID, messageID: 'progress', text: 'private', time: { start: 1 } },
        { type: 'tool' as const, id: 'tool', sessionID, messageID: 'progress', callID: 'call', tool: 'bash',
            state: { status: 'completed' as const, input: {}, output: 'log', time: { start: 1, end: 2 } } },
    ];
    expect(reader.stream(live, sealed).map(item => item.text)).toEqual(['progress']);
    const history = [...initial, answer('progress', 'tool-calls'), answer('next', 'tool-calls'), answer('final', 'stop')];
    expect(reader.observe(history, false).updates.map(item => item.text)).toEqual(['next', 'final']);
    expect(reader.observe(history, false).updates).toEqual([]);
});

test('lead Chat reads direct updates and published answers, Activity includes background steps without replay', () => {
    const reader = new ConversationSpeech();
    const history = [user];
    const chat = (published = {}) => reader.observe(leadConversation(history, published).messages, true, undefined, published).updates.map(item => item.text);
    expect(chat()).toEqual([]);
    history.push(answer('direct', 'tool-calls'), answer('summary', 'stop'), wake, answer('internal', 'tool-calls'));
    expect(chat()).toEqual(['direct', 'summary']);
    history.push(answer('report', 'stop'));
    expect(chat()).toEqual([]);
    expect(chat({ report: true })).toEqual(['report']);
    expect(reader.observe(history, false).updates).toEqual([]);
    history.push(answer('working', 'tool-calls'));
    expect(reader.observe(history, false).updates.map(item => item.text)).toEqual(['working']);
    expect(chat({ report: true })).toEqual([]);
    expect(reader.observe(history, false).updates).toEqual([]);
});

test('speaks questions and visible choices without the UI program or field identifiers', async () => {
    const program = 'root = Stack([a])\na = Choice("internal",["Yes","No"],"Continue?")';
    const item = { message: 'msg', key: 'page', text: 'Approval', program };
    expect(await spokenText(item)).toBe('Continue?\nYes\nNo');
    expect(await spokenText({ ...item, program: undefined, text: '```openui-lang\n' + program + '\n```' })).toBe('Continue?\nYes\nNo');
    expect(await spokenText({ ...item, program: undefined, text: 'Ready.\n~~~log\nhidden\n~~~\n\n    secret()\n' })).toBe('Ready.');
});

test('Chat drops queued Activity narration even when the same message keeps a decision card', () => {
    const reader = new ConversationSpeech();
    const history = [user, answer('done', 'stop'), wake];
    reader.observe(history, false);
    const card = '```openui-lang\nroot = Stack([a])\na = Card("Continue?",[Button("Go")])\n```';
    history.push(answer(`private notes\n${card}`, 'stop'));
    const [internal] = reader.observe(history, false).updates;
    const chat = leadConversation(history, {}, () => card).messages;
    expect(chat.at(-1)?.info.id).toBe(internal.message);
    expect(visibleSpeech(chat)(internal)).toBe(false);
    expect(visibleSpeech(history)(internal)).toBe(true);
});

test('publishing an older background result reads only the newly visible prose', async () => {
    const reader = new ConversationSpeech();
    const history = [user, answer('done', 'stop'), wake];
    reader.observe(leadConversation(history).messages, true);
    const card = '```openui-lang\nroot = Stack([a])\na = Card("Continue?",[Button("Go")])\n```';
    const result = answer('result', 'stop');
    result.parts = [{ id: 'result:text:0', messageID: 'result', sessionID, type: 'text', text: `Published.\n${card}` }];
    history.push(result);
    const preview = reader.observe(leadConversation(history, {}, () => card).messages, true);
    expect(await spokenText(preview.updates[0])).toBe('Continue?\nGo');
    history.push({ ...user, info: { ...user.info, id: 'new' } });
    reader.observe(leadConversation(history, {}, () => card).messages, true);
    const published = { result: true };
    const update = reader.observe(leadConversation(history, published).messages, true, undefined, published);
    expect(await spokenText(update.updates[0])).toBe('Published.');
});
