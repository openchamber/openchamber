// Settings that act on their own: modes for new chats, and a classifier the person chose, played by the stand-in.
import type { Json } from '../../model.ts';
import type { Scene, Step } from '../play.ts';

const S = 'ses_scene0001';
const T = 'ses_scene0002';
const chat = (id = S, more: Record<string, Json> = {}) => ({ do: 'chat' as const, chat: { id, title: 'Scene', directory: '/p/project', agent: 'build', model: { providerID: 'stub', id: 'alpha' },
  time: { created: 1700000000000, updated: 1700000000000 }, ...more } });
const files = {
  'data/classification.json': { version: 1, source: 'custom' },
  'data/classifier-endpoint.json': { version: 1, endpoint: { url: 'http://127.0.0.1:STUB/classify', model: 'judge', key: 'scene-key' } },
};
const says = (answers: Json, times = 1, status = 200): Step => ({ opencode: { do: 'answer', match: 'POST /classify', status, times, body: { answers } } });
const scores = (more: Record<string, number> = {}): Json => Object.fromEntries(Object.entries({ recap: 0.1, report: 0.1, agent_continues: 0.1, waits_reader: 0.1, offers_agent: 0.1, review_ready: 0.1, ...more }).map(([id, noul]) => [id, { noul }]));
const turn = (text = 'The parser is done and its tests pass.', id = S): Step[] => [
  { path: `/api/session/${id}/prompt`, body: { text: 'Write the parser' } }, { sleep: 400 }, { opencode: { do: 'end', id, text } }, { sleep: 3000 }, { path: `/api/session/${id}` },
];
const evaluate = (more: Record<string, Json> = {}): Step => ({ method: 'POST', path: '/api/openchamber/permission-evaluate', as: 'none', headers: { authorization: 'Bearer {{agentToken}}' },
  body: { sessionID: T, agent: 'build', action: 'bash', resources: ['make ship'], metadata: {}, source: { type: 'tool', messageID: 'msg_scene0001', id: 'call_1' }, effect: 'ask', ...more } });
const mode = (value: string) => ({ metadata: { permissions: { mode: value } } });
const goal = { id: 'goal-scene-1', objective: 'Ship it', status: 'active', tokensUsed: 0, turnsUsed: 0, createdAt: 1700000000000, updatedAt: 1700000000000 };
const look = (id = S): Step => ({ path: `/api/session/${id}` });
const create = (body: Record<string, Json>): Step => ({ path: '/api/session', body: { location: { directory: '/p/project' }, ...body } });

export const scenes: Scene[] = [
  { id: 'classifier-offers-a-review', files, settings: { sessionReviewOfferEnabled: true }, chats: [chat()], steps: [says(scores({ review_ready: 0.9 })), ...turn()] },
  { id: 'classifier-sees-no-review', files, settings: { sessionReviewOfferEnabled: true }, chats: [chat()], steps: [says(scores({ review_ready: 0.6 })), ...turn()] },
  { id: 'classifier-review-offer-off', files, chats: [chat()], steps: [says(scores({ review_ready: 0.9 })), ...turn()] },
  { id: 'classifier-waits-for-the-person', files, chats: [chat()], steps: [says(scores({ waits_reader: 0.9 })), ...turn('Shall I go on with the second file?')] },
  { id: 'classifier-writes-a-recap', files, chats: [chat()], steps: [says(scores({ recap: 0.9, offers_agent: 0.9 })),
    { opencode: { do: 'answer', match: 'generate/text', status: 200, body: { data: { text: '{"recap":"The parser works.","quote":"I can also write its guide.","replies":["Write the guide"]}' } } } },
    ...turn('The parser is done. I can also write its guide.'),
    { sleep: 2000 }, look(), { path: `/api/session/${S}/prompt`, body: { text: 'Write the guide' } }, { sleep: 1500 }, look()] },
  { id: 'classifier-fails', files, settings: { sessionReviewOfferEnabled: true }, chats: [chat()], steps: [says(scores(), 1, 500), ...turn()] },
  ...Object.entries({ done: [0.9, 0.1, 0.1], open: [0.1, 0.9, 0.1], person: [0.1, 0.9, 0.9] }).map(([name, [all_done, remaining, needs_user]]): Scene => ({
    id: `classifier-goal-${name}`, files, settings: { sessionRecapEnabled: false, sessionSuggestionEnabled: false, sessionGoalMaxAutoTurns: 1, sessionGoalChecker: 'classifier' }, chats: [chat()], steps: [
      says({ ...(scores() as Record<string, Json>), all_done: { noul: all_done ?? 0 }, remaining: { noul: remaining ?? 0 }, needs_user: { noul: needs_user ?? 0 } }, 4),
      { method: 'POST', path: `/api/openchamber/sessions/${S}/metadata`, body: { patch: { openchamber: { goal } } } }, { sleep: 300 }, { opencode: { do: 'start', id: S } }, { sleep: 500 }, { opencode: { do: 'end', id: S, text: 'One part is done.' } }, { sleep: 7000 }, look(),
    ] })),
  { id: 'classifier-permission-evaluate', files, chats: [chat(), chat(T, mode('safety'))], steps: [
    says({ kind: { choice: 'routine', confidence: 0.9 } }), evaluate(), says({ kind: { choice: 'discard_uncommitted', confidence: 0.9 } }), evaluate({ resources: ['make other'] }),
    says({ kind: { choice: 'unheard_of', confidence: 0.9 } }), evaluate({ resources: ['make third'] }), says({}), evaluate({ resources: ['make fourth'] }), says({}, 1, 500), evaluate({ resources: ['make fifth'] }),
    evaluate({ resources: ['make ship'] }),
  ] },
  // A new chat starts in the mode of the settings. A child follows its parent and a fork takes the mode of its source.
  ...['ask', 'safety', 'auto', 'strange'].map((value): Scene => ({ id: `permissions-new-chat-${value}`, settings: { permissionDefaultMode: value }, chats: [chat()], steps: [
    create({ id: 'ses_scene0011' }), { sleep: 800 }, look('ses_scene0011'), create({ id: 'ses_scene0012', parentID: 'ses_scene0011' }), { sleep: 800 }, look('ses_scene0012'),
    create({ id: 'ses_scene0013', parentID: 'ses_scene0011', ...mode(value === 'strange' ? 'auto' : value) }), { sleep: 800 }, look('ses_scene0013'), create({ id: 'ses_scene0014', ...mode('ask') }), { sleep: 800 }, look('ses_scene0014'),
    { method: 'POST', path: '/api/session/ses_scene0011/fork', body: {} }, { sleep: 800 }, { path: '/api/session' }, evaluate({ sessionID: 'ses_scene0012' }), evaluate({ sessionID: 'ses_scene0014' }),
  ] })),
  // Modes an older version kept in the settings move to a chat when it works.
  { id: 'permissions-kept-in-the-settings', settings: { sessionWorkEnabled: false, permissionAutoAccept: { sessions: { [S]: 'auto', [T]: 'safety', ses_scene0003: 'auto' }, revision: 3 } }, chats: [chat(), chat(T), chat('ses_scene0003', mode('ask'))], steps: [
    look(), evaluate({ sessionID: S }), ...turn(), evaluate({ sessionID: S }), { opencode: { do: 'start', id: 'ses_scene0003' } }, { sleep: 800 }, look('ses_scene0003'), look(T),
  ] },
  // Older still: one switch, whose meaning is the safety net. A damaged file of it counts as off. Changing something else of the chat must not change its mode.
  ...[{ enabled: true, threshold: 0.6 }, { enabled: false, threshold: 0.6 }, { enabled: true }].map((safetyNet, at): Scene => ({ id: `permissions-kept-switch-${['guarded', 'plain', 'damaged'][at]}`, settings: { sessionWorkEnabled: false, permissionAutoAccept: { sessions: { [S]: true, [T]: false }, revision: 3 } },
    files: { 'data/routing.json': { version: 1, safetyNet } }, chats: [chat(), chat(T)], steps: [
      look(), look(T), { method: 'POST', path: `/api/openchamber/sessions/${S}/metadata`, body: { patch: { openchamber: { pinned: true } } } }, look(), ...turn(), look(), evaluate({ sessionID: S }), evaluate({ sessionID: T }),
    ] })),
];
