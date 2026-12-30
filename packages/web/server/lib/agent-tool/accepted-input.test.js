import { describe, expect, it } from 'vitest';
import { acceptInput } from './accepted-input.js';

describe('forms agents send for the same call', () => {
  it.each([
    ['squad.message', { squadId: 's', squad: { key: 'pin', message: 'Finish' } }, { squadId: 's', squad: { to: { task: 'pin' }, text: 'Finish' } }],
    ['squad.message', { squadId: 's', squad: { to: 'pin', text: 'Finish' } }, { squadId: 's', squad: { to: { task: 'pin' }, text: 'Finish' } }],
    ['squad.message', { squadId: 's', squad: { to: { role: 'check' }, text: 'Finish' } }, { squadId: 's', squad: { to: { role: 'check' }, text: 'Finish' } }],
    ['squad.knowledge', { squadId: 's', squad: { note: 'A rule' } }, { squadId: 's', squad: { knowledge: ['A rule'] } }],
    ['squad.knowledge', { squadId: 's', squad: { limit: 100 } }, { squadId: 's', squad: { limit: 50 } }],
    ['squad.configure', { squadId: 's', squad: { key: 'check', dependsOn: ['a'] } }, { squadId: 's', squad: { tasks: [{ key: 'check', dependsOn: ['a'] }] } }],
    ['squad.resolve', { squadId: 's', key: 'a', attempt: 1, decision: 'retry', reason: 'r' }, { squadId: 's', squad: { key: 'a', attempt: 1, decision: 'retry', reason: 'r' } }],
    ['squad.enqueue', { squadId: 's', squad: { tasks: [{ key: 'a', brief: 'b', acceptance: ['x', 'y'] }] } }, { squadId: 's', squad: { tasks: [{ key: 'a', brief: 'b', acceptance: 'x\ny' }] } }],
    ['squad.status', { squadId: 's', typo: 1 }, { squadId: 's', typo: 1 }],
    ['lead.board', { sessionId: 'ses_a' }, { item: 'ses_a' }],
    ['lead.board', { judged: 'ses_a, squad_b/c' }, { judged: ['ses_a', 'squad_b/c'] }],
    ['lead.board', { ids: ['ses_a'] }, { judged: ['ses_a'] }],
    ['lead.digest', { questions: [{ id: 'q', options: [{ label: 'Yes', description: 'Faster', recommended: true }, 'No'] }] }, { questions: [{ id: 'q', recommended: 'Yes', options: [{ label: 'Yes', effect: 'Faster' }, 'No'] }] }],
    ['wait.start', { kind: 'timer', minutes: 60, note: 'Read quotas' }, { source: 'timer', args: { minutes: 60, note: 'Read quotas' } }],
    ['wait.start', { source: 'alarm', args: { note: 'Review', when: [{ session: 'ses_a' }] } }, { source: 'alarm', args: { note: 'Review', when: [{ session: 'ses_a' }] } }],
    ['wait.start', { source: 'kit/deploy', note: 'Mine', args: { label: 'prod', note: 'Night' } }, { source: 'kit/deploy', args: { label: 'prod', note: 'Night' } }],
    ['wait.start', { source: 'pr', url: 'https://x/pull/1' }, { source: 'pr', url: 'https://x/pull/1' }],
    ['session.messages', { sessionId: 'x', last: 60, limit: 60 }, { sessionId: 'x', limit: 60 }],
    ['session.messages', { sessionId: 'x', last: true }, { sessionId: 'x', last: true }],
    ['session.send', { sessionId: 'x', model: 'claude-agent/opus#medium' }, { sessionId: 'x', model: 'claude-agent/opus', variant: 'medium' }],
    ['usage.read', { provider: 'claude-agent' }, { providerId: 'claude' }],
    ['memory.save', { scope: 'user', type: 'feedback', content: 'c' }, { scope: 'global', type: 'preference', body: 'c' }],
  ])('%s %j', (action, given, expected) => {
    expect(acceptInput(action, given)).toEqual({ input: expected });
  });

  it('drops the track fields of a lead whose instructions still name them', () => {
    expect(acceptInput('squad.create', { goal: 'Ship', approvedModels: ['a/b'], directionId: 'wave-2' })).toEqual({ input: { squad: { goal: 'Ship', approvedModels: ['a/b'] } } });
    expect(acceptInput('session.create', { prompt: 'Build', ownWork: true, directionId: 'wave-2' })).toEqual({ input: { prompt: 'Build', ownWork: true } });
    expect(acceptInput('lead.digest', { news: ['Green'], tracks: [{ id: 'ci' }] })).toEqual({ input: { news: ['Green'] } });
    expect(acceptInput('lead.digest', { tracks: [{ id: 'ci', close: true }] })).toEqual({ input: { tracks: [{ id: 'ci', close: true }] } });
    expect(acceptInput('lead.digest', { questions: [{ id: 'q', close: true, directionId: 'wave-2' }] })).toEqual({ input: { questions: [{ id: 'q', close: true }] } });
    expect(acceptInput('lead.decisions', { topic: 'CI', decision: 'Keep', reason: 'Works', directionId: 'wave-2' })).toEqual({ input: { topic: 'CI', decision: 'Keep', reason: 'Works' } });
  });
});
