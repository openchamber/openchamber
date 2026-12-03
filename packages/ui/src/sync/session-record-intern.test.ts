import { describe, expect, test } from 'bun:test'
import type { GlobalSessionRecord } from '@/stores/globalSessions'
import { internSessionRecord } from './session-record-intern'

const record = (id: string, title: string, extra: Partial<GlobalSessionRecord> = {}): GlobalSessionRecord => ({
  id, projectID: 'p', directory: '/repo', title, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
  metadata: { openchamber: { assist: { forMessageID: 'm', recap: 'r' } } },
  ...extra,
})

describe('internSessionRecord', () => {
  test('a second parse of an unchanged session returns the object already held', () => {
    const first = internSessionRecord('runtime-a', record('ses_intern_a', 'one'))
    const again = internSessionRecord('runtime-a', record('ses_intern_a', 'one'))
    expect(again).toBe(first)
  })

  test('any changed field, nested or added, keeps the new object and makes it the one held', () => {
    const first = internSessionRecord('runtime-a', record('ses_intern_b', 'one'))
    const renamed = record('ses_intern_b', 'two')
    expect(internSessionRecord('runtime-a', renamed)).toBe(renamed)
    const nested = record('ses_intern_b', 'two', { tokens: { input: 1, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } })
    expect(internSessionRecord('runtime-a', nested)).toBe(nested)
    const added = { ...nested, parentID: 'ses_parent' }
    expect(internSessionRecord('runtime-a', added)).toBe(added)
    expect(internSessionRecord('runtime-a', record('ses_intern_b', 'one'))).toBe(first)
  })

  test('a late page with an older version does not hide the newer record still held', () => {
    const renamed = internSessionRecord('runtime-a', record('ses_intern_e', 'new'))
    internSessionRecord('runtime-a', record('ses_intern_e', 'old'))
    expect(internSessionRecord('runtime-a', record('ses_intern_e', 'new'))).toBe(renamed)
  })

  test('runtimes never share a record, even under the same session id', () => {
    const inA = internSessionRecord('runtime-a', record('ses_intern_d', 'one'))
    const inB = record('ses_intern_d', 'one')
    expect(internSessionRecord('runtime-b', inB)).toBe(inB)
    expect(internSessionRecord('runtime-a', record('ses_intern_d', 'one'))).toBe(inA)
  })

  test('arrays compare by position and length', () => {
    const first = internSessionRecord('runtime-a', record('ses_intern_c', 'one', { metadata: { tags: ['a', 'b'] } }))
    expect(internSessionRecord('runtime-a', record('ses_intern_c', 'one', { metadata: { tags: ['a', 'b'] } }))).toBe(first)
    const reordered = record('ses_intern_c', 'one', { metadata: { tags: ['b', 'a'] } })
    expect(internSessionRecord('runtime-a', reordered)).toBe(reordered)
  })
})
