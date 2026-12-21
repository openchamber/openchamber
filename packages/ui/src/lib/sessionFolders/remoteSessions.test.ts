import { describe, expect, test } from 'bun:test';
import { remoteSessionsOf } from './remoteSessions';

describe('sessions of other machines from the folder snapshot', () => {
  test('a malformed machine entry is skipped without dropping the other machines', () => {
    const byScope = remoteSessionsOf({
      '/repo': {
        broken: { machine: { name: 'Broken' }, sessions: 'nope' },
        laptop: { machine: { name: 'Laptop', serverId: 'srv' }, sessions: { s1: { title: 'Plan', pin: { at: 3, list: null } } } },
      },
      '/other': 'not a map',
    });
    expect([...byScope.keys()]).toEqual(['/repo']);
    expect(byScope.get('/repo')?.get('s1')).toEqual({ id: 's1', title: 'Plan', machineName: 'Laptop', serverId: 'srv', pin: { at: 3, list: null } });
  });

  test('a missing or unreadable value means no remote sessions', () => {
    expect(remoteSessionsOf(undefined).size).toBe(0);
    expect(remoteSessionsOf([1, 2]).size).toBe(0);
  });
});
