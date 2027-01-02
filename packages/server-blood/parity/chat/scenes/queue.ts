// Messages that wait for the agent to finish.
import type { Json } from '../../model.ts';
import type { Ask, Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const chat = (id = S, more: Record<string, Json> = {}) => ({ do: 'chat' as const, chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' }, time: { created: 1700000000000, updated: 1700000000000 }, ...more } });
const config = { providerID: 'stub', modelID: 'alpha', agent: 'build' };
const item = (text: string, more: Record<string, Json> = {}): Json => ({ content: text, text, attachments: [], context: [], sendConfig: config, ...more });
const at = (id = S) => `/api/message-queue/sessions/${id}`;
const add = (text: string, more: Record<string, Json> = {}, keep?: string, outer: Record<string, Json> = {}): Ask => ({ path: `${at()}/items`, body: { directory: '/p/project', item: item(text, more), ...outer }, ...(keep ? { keep: { [keep]: 'itemId' } } : {}) });
const all: Ask = { path: '/api/message-queue' };
const sent: Step = { until: { sent: '/prompt' } };
const busy: Step = { opencode: { do: 'start', id: S } };
const end = (text = 'Done.'): Step => ({ opencode: { do: 'end', id: S, text } });

export const scenes: Scene[] = [
  { id: 'queue-idle-chat-sends-at-once', chats: [chat()], steps: [all, add('One'), sent, all, end(), all] },
  { id: 'queue-waits-for-the-turn', chats: [chat()], steps: [busy, add('One', {}, 'one'), add('Two', {}, 'two'), { sleep: 900 }, all, end(), sent, all, end('First answer.'), sent, all, end('Second answer.'), { sleep: 900 }, all] },
  { id: 'queue-survives-restart', chats: [chat()], steps: [busy, add('One'), add('Two'), { restart: 'stop' }, all, end(), sent, all, { restart: 'kill' }, all, end('First answer.'), sent, all] },
  { id: 'queue-edit', chats: [chat()], steps: [busy, add('One', {}, 'one'), add('Two', {}, 'two'), add('Three', {}, 'three'),
    { method: 'PUT', path: `${at()}/order`, body: { itemIds: ['{{three}}', '{{one}}', '{{two}}'] } }, { method: 'PUT', path: `${at()}/order`, body: { itemIds: ['{{three}}'] } }, { method: 'PUT', path: `${at()}/order`, body: { itemIds: 'x' } },
    { method: 'POST', path: `${at()}/items/{{one}}/take` }, { method: 'POST', path: `${at()}/items/{{one}}/take` }, { method: 'DELETE', path: `${at()}/items/{{two}}` }, { method: 'DELETE', path: `${at()}/items/{{two}}` },
    add('Four'), { method: 'POST', path: `${at()}/take` }, { method: 'POST', path: `${at()}/take` }, add('Five'), { method: 'DELETE', path: at() }, { method: 'DELETE', path: at() }, all] },
  // Everything the parser refuses or repairs.
  { id: 'queue-refuses-bad-items', chats: [chat()], steps: [busy, ...([
    null, 'x', {}, { content: 'x' }, { content: 'x', sendConfig: { providerID: 'stub' } }, { content: '  ', sendConfig: config }, { content: 'x'.repeat(200_001), sendConfig: config },
    { content: 'x', sendConfig: config, attachments: [{}] }, { content: 'x', sendConfig: config, attachments: ['a'] }, { content: 'x', sendConfig: config, context: [{ kind: 'other', text: 'a' }] }, { content: 'x', sendConfig: config, context: [{ kind: 'context', text: 'a' }] },
    { content: 'x', sendConfig: config, goal: 'a' }, { content: 'x', sendConfig: config, goal: { tokenBudget: -1 } }, { content: 'x', sendConfig: config, goal: { tokenBudget: 1.5 } }, { content: '', attachments: [{ dataUrl: 'data:text/plain;base64,YQ==', filename: 'a.txt', mimeType: 'text/plain' }], sendConfig: config, goal: {} },
    { action: 'compact', content: 'x', context: [{ kind: 'instruction', text: 'a' }] }, { action: 'compact', actionSelection: 'captured' }, { content: 'x', sendConfig: config, scheduledTask: { projectId: 'p', taskId: 't' } },
  ] as Json[]).map((body): Ask => ({ path: `${at()}/items`, body: { directory: '/p/project', item: body } })),
    { path: `${at()}/items`, body: { item: item('no folder') } }, { path: `${at()}/items`, body: { directory: 7, item: item('number folder') } }, { path: `${at()}/items`, body: [] }, { path: `${at()}/items`, raw: '{' }, { path: `${at()}/items`, raw: 'x', type: 'text/plain' },
    { path: `${at('no')}/items`, body: { directory: '/p/project', item: item('short id') } }, { path: `${at('ses_a%2Fb')}/items`, body: { directory: '/p/project', item: item('slash id') } }, add('bad key', {}, undefined, { clientKey: 'short' }), add('bad key', {}, undefined, { clientKey: 5 }), all] },
  { id: 'queue-keeps-what-it-knows', chats: [chat()], steps: [busy,
    add('\n\n  Trimmed lines  \n\n'), add('Extra', { unknown: 1, agentMention: ' explore ', skills: ['notes', ' ', 3, 'notes'], contextPreview: 'p'.repeat(150), goal: { tokenBudget: 5, objective: ' Ship ' } }),
    add('', { attachments: [{ id: 'att1', filename: 'a.txt', mimeType: 'text/plain', size: 1, dataUrl: 'data:text/plain;base64,YQ==', source: 'local', more: 1 }] }, 'att'), add('Variant', { sendConfig: { ...config, variant: 'high', agent: ' plan ', extra: 1 } }),
    add('Context', { context: [{ kind: 'context', text: 'First line\nSecond', metadata: { openchamberContext: { text: 'Shown\nmore' } }, instructions: ' Do so ' }, { kind: 'instruction', text: 'Hidden' }, { kind: 'synthetic', text: 'Note', id: 'msg_scene00000001' }, { kind: 'synthetic', text: 'Note', id: 'bad' }] }, 'ctx'),
    all, { method: 'POST', path: `${at()}/items/{{att}}/take` }, { method: 'POST', path: `${at()}/items/{{ctx}}/take` }, { method: 'POST', path: `${at()}/take` }] },
  // A recap is written a second after each turn, in the middle of the next message. Other scenes cover it.
  { id: 'queue-sends-everything-it-holds', settings: { sessionRecapEnabled: false, sessionSuggestionEnabled: false }, chats: [chat()], steps: [busy,
    add('Look', { agentMention: 'explore', attachments: [{ id: 'att1', filename: 'a.txt', mimeType: 'text/plain', size: 1, dataUrl: 'data:text/plain;base64,YQ==', source: 'local' }, { filename: 'b c.png', mimeType: 'image/png', dataUrl: 'data:image/png;base64,YQ==' }], sendConfig: { ...config, variant: 'high' } }),
    add('Context', { context: [{ kind: 'context', text: 'Given', metadata: { a: 1 }, instructions: 'Do so' }, { kind: 'instruction', text: 'Hidden' }, { kind: 'synthetic', text: 'Note', id: 'msg_scene00000001' }] }),
    add('With a skill', { skills: ['notes', 'absent'] }), add('/Deploy now please'), add('/notes'), add('/missing command'), add('Keep', { sendConfig: { ...config, keepSessionModel: true, keepSessionAgent: true } }),
    end(), sent, end(), sent, end(), sent, end(), { until: { sent: '/command' } }, end(), { sleep: 1200 }, end(), sent, { ...end(), aside: true }, { sleep: 2500 }, end(), all] },
  { id: 'queue-goal-item', chats: [chat()], steps: [busy, add('Build it', { goal: { tokenBudget: 1000 } }), end(), sent, { sleep: 300 }, all] },
  { id: 'queue-compact', chats: [chat()], steps: [busy, { path: `${at()}/items`, body: { directory: '/p/project', item: { action: 'compact', content: '' } }, keep: { c: 'itemId' } }, add('After'), { method: 'POST', path: `${at()}/items/{{c}}/take` }, { method: 'POST', path: `${at()}/take` },
    { path: `${at()}/items`, body: { directory: '/p/project', item: { action: 'compact', actionSelection: 'captured', content: '/compact', sendConfig: config } } }, all, end(), { until: { sent: '/compact' } }, { opencode: { do: 'compact', id: S } }, { until: { sent: '/model' } }, { until: { sent: '/compact' } }, { opencode: { do: 'compact', id: S } }, all] },
  { id: 'queue-stop-holds-two-seconds', chats: [chat()], steps: [busy, add('After the stop'), { method: 'POST', path: `/api/session/${S}/interrupt` }, { sleep: 1500 }, all, sent, all] },
  { id: 'queue-retries-after-a-failure', chats: [chat()], steps: [{ opencode: { do: 'answer', match: 'POST .*/prompt', status: 500, times: 2 } }, add('Try me'), { until: { sent: '/prompt' } }, all, { until: { sent: '/prompt' } }, all, { until: { sent: '/prompt' } }, all] },
  { id: 'queue-refused-by-opencode', chats: [chat()], steps: [{ opencode: { do: 'answer', match: 'POST .*/agent', status: 404, body: { _tag: 'AgentNotFoundError', message: 'No agent' }, times: 1 } }, add('Try me'), { until: { sent: '/agent' } }, all, { until: { sent: '/prompt' } }, all] },
  { id: 'queue-slow-send', chats: [chat()], steps: [{ opencode: { do: 'answer', match: 'POST .*/prompt', hang: true, times: 1 } }, add('Slow', {}, 'one', { clientKey: 'client-key-1' }), add('Next', {}, 'two'), { until: { sent: '/prompt' } },
    all, { method: 'DELETE', path: `${at()}/items/{{one}}` }, { method: 'POST', path: `${at()}/items/{{one}}/take` }, { method: 'DELETE', path: `${at()}/enqueues/client-key-1` }, { method: 'PUT', path: `${at()}/order`, body: { itemIds: ['{{two}}', '{{one}}'] } }, { method: 'POST', path: `${at()}/take` }, { method: 'DELETE', path: at() }, all] },
  { id: 'queue-client-key', chats: [chat()], steps: [busy, add('One', {}, 'one', { clientKey: 'client-key-1' }), add('One again', {}, undefined, { clientKey: 'client-key-1' }), { method: 'DELETE', path: `${at()}/enqueues/client-key-2` }, add('Came late', {}, undefined, { clientKey: 'client-key-2' }), add('Same key later', {}, undefined, { clientKey: 'client-key-2' }),
    { method: 'DELETE', path: `${at()}/enqueues/client-key-1` }, { method: 'DELETE', path: `${at()}/enqueues/bad` }, { method: 'DELETE', path: `${at()}/enqueues/client-key-2` }, all, add('Sent', {}, undefined, { clientKey: 'client-key-3' }), end(), sent, { method: 'DELETE', path: `${at()}/enqueues/client-key-3` }, add('Sent twice', {}, undefined, { clientKey: 'client-key-3' })] },
  { id: 'queue-holds-twenty', chats: [chat()], steps: [busy, ...Array.from({ length: 22 }, (_, i) => add(`Number ${i}`)), all] },
  { id: 'queue-unknown-chat', steps: [add('Nobody there'), { sleep: 900 }, all, { method: 'DELETE', path: at('ses_scene0009') }, { method: 'POST', path: `${at('ses_scene0009')}/take` }, { method: 'POST', path: `${at('ses_scene0009')}/items/x/take` }, { method: 'DELETE', path: `${at('ses_scene0009')}/items/x` }, { method: 'PUT', path: `${at('ses_scene0009')}/order`, body: { itemIds: ['a'] } },
    { method: 'PUT', path: `${at('ses_scene0009')}/order`, body: { itemIds: [' '] } }, { method: 'DELETE', path: at('no') }, { method: 'POST', path: `${at('no')}/take` }] },
  { id: 'queue-chat-goes-away', chats: [chat(), chat('ses_scene0002')], steps: [busy, { opencode: { do: 'start', id: 'ses_scene0002' } }, add('Lost'), { path: `${at('ses_scene0002')}/items`, body: { directory: '/p/project', item: item('Moves') } }, { method: 'DELETE', path: `/api/session/${S}` }, all,
    { opencode: { do: 'emit', type: 'session.moved', data: { sessionID: 'ses_scene0002', location: { directory: '/p/other' }, projectID: 'project-other' }, directory: '/p/other' } }, all] },
  // The prompt waits for two seconds, and meanwhile the chat moves. Its next message goes to the new folder.
  ...([200, 500] as const).map((status): Scene => ({ id: status === 200 ? 'queue-chat-moves-while-sending' : 'queue-chat-moves-and-send-fails', chats: [chat()], steps: [{ opencode: { do: 'answer', match: 'POST .*/prompt', delay: 2000, ...(status === 500 && { status }), times: 1 } }, add('First'), add('Second'), { until: { sent: '/prompt' } },
    { opencode: { do: 'start', id: S } }, { opencode: { do: 'chat', chat: { id: S, title: 'Scene', directory: '/p/other' } } },
    { opencode: { do: 'emit', type: 'session.moved', data: { sessionID: S, location: { directory: '/p/other' }, projectID: 'project-other' }, directory: '/p/other' } }, { sleep: 3500 }, all, end(), { sleep: 2500 }, all] })),
  { id: 'queue-other-folder', chats: [chat(S, { directory: '/p/other' })], steps: [busy, { path: `${at()}/items`, body: { directory: '/p/other', item: item('In the other project') } }, all, end(), sent, end('Done there.'), all] },
  { id: 'queue-unlisted-folder', chats: [chat(S, { directory: '/p/home/loose' })], files: { 'home/loose/a.txt': 'a' }, steps: [busy, { path: `${at()}/items`, body: { directory: '/p/home/loose', item: item('Anywhere') } }, all, end(), sent, all] },
  { id: 'queue-at-once', racing: true, chats: [chat()], steps: [busy, add('One', {}, 'one'), add('Two', {}, 'two'), { together: [{ method: 'DELETE', path: `${at()}/items/{{one}}` }, { method: 'POST', path: `${at()}/items/{{two}}/take` }] }, all, { together: [{ method: 'DELETE', path: at() }, all] }, all] },
  { id: 'queue-and-draft-at-once', chats: [chat()], steps: [busy, { together: [add('Queued'), { method: 'PUT', path: '/api/session-drafts/one', body: { directory: '/p/project', text: 'Typing' } }] }, all, { path: '/api/session-drafts' }, { restart: 'stop' }, all, { path: '/api/session-drafts' }, end(), sent, all] },
  { id: 'queue-opencode-away', chats: [chat()], steps: [busy, add('Waits'), { opencode: { do: 'stream', open: false } }, { sleep: 400 }, add('More'), all, { opencode: { do: 'stream', open: true } }, { sleep: 6000 }, end(), sent, all] },
  { id: 'queue-unfinished-tail', chats: [chat('ses_scene0001', { messages: undefined } as never)], steps: [{ opencode: { do: 'chat', chat: { id: S, title: 'Scene', directory: '/p/project' }, messages: [{ id: 'msg_scene0001', type: 'assistant', content: [], time: { created: 1700000000000 } }] } }, add('Old tail does not matter'), sent, all] },
  { id: 'queue-file-of-the-old-server', chats: [chat(), { do: 'start', id: S }], files: { 'data/message-queue.json': { version: 1, revision: 5, sessions: { [S]: { directory: '/p/project', items: [{ id: 'queued-1700000000000-abcdefg', createdAt: 1700000000000, content: 'Left over', text: 'Left over', attachments: [], context: [], sendConfig: config }, { id: 'broken' }] }, x: { directory: '/p/project', items: [] }, ses_bad: 4 } } }, steps: [all, end(), sent, all] },
  { id: 'queue-broken-file', files: { 'data/message-queue.json': '{' }, steps: [all, { look: 'data/message-queue.json' }] },
  { id: 'queue-callers', chats: [chat()], steps: [busy, ...(['none', 'wrong cookie', 'foreign origin', 'no origin', 'device', 'hub', 'revoked'] as const).flatMap((as): Ask[] => [{ ...all, as }, { ...add(`From ${as}`), as }, { method: 'POST', path: `${at()}/take`, as }, { method: 'DELETE', path: at(), as }, { method: 'PUT', path: `${at()}/order`, body: { itemIds: [] }, as }, { path: `${at()}/items`, raw: '{', as }]), all] },
  { id: 'queue-recap-off', settings: { sessionRecapEnabled: false, sessionSuggestionEnabled: false, sessionDoneHintEnabled: false, sessionWorkEnabled: false }, chats: [chat()], steps: [busy, add('One'), end(), sent, end(), all] },
];
