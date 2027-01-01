import { describe, expect, test } from 'bun:test';

import type { Metadata, Session } from '@/lib/opencode/model';

import { derivedLeadAvatar } from './leadAvatar';
import { getLeadAvatar, getLeadDigest, hasOpenLeadQuestion, isLeadSession, leadReplySchema, leadReplyText, readSessionReport, withDismissedSuggestions, withLeadAvatar, withSessionLead } from './sessionLead';

const lead = (digest: Metadata, dismissed: string[] = [], answered?: string[]): Metadata => {
  const stored: Metadata = { at: 1, digest, dismissed };
  if (answered) stored.answered = answered;
  return { openchamber: { lead: stored } };
};

const session = (metadata: Metadata): Session => ({
  id: 'ses_1', projectID: 'project', directory: '/repo', title: 'Lead', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata,
});

const question = (id: string): Metadata => ({
  id, title: `Title ${id}`, about: 'What this is about', question: 'Which one?',
  options: [{ label: 'Keep', effect: 'Nothing changes' }, { label: 'Drop' }], recommended: 'Keep', sessionId: 'ses_child', at: 7,
});

describe('lead digest', () => {
  test('hides legacy news, answered revisions and dismissed suggestions', () => {
    const metadata = lead({
      questions: [question('relay'), question('license')],
      tracks: [{ id: 'sync', title: 'Sync', line: 'tests running', sessionId: 'ses_child' }],
      news: [{ text: 'Merged the fix', at: 9 }],
      suggestions: ['Speed up CI', 'Drop v1'],
      needsYou: null,
      now: null,
      updatedAt: 10,
    }, ['drop  V1'], ['license@7', 'relay@3', 'relay']);
    expect(getLeadDigest(session(metadata))).toEqual({
      questions: [question('relay')],
      tracks: [{ id: 'sync', title: 'Sync', line: 'tests running', sessionId: 'ses_child' }],
      suggestions: ['Speed up CI'],
      updatedAt: 10,
    });
  });

  test('reads a digest stored before question cards with matching ids and lines as tracks', () => {
    const metadata = lead({
      needsYou: ['Keep the old relay?', { question: 'Which license?', options: ['MIT', 'Apache'], recommended: 'MIT' }],
      now: ['relay: waiting on CI'], news: ['Merged the fix'], suggestions: [], updatedAt: 5,
    });
    expect(getLeadDigest(session(metadata))).toEqual({
      questions: [
        { id: 'q-7v98d4', title: 'Keep the old relay?', about: '', question: '', options: [], recommended: undefined, sessionId: undefined, at: 5 },
        { id: 'q-1yr8pw2', title: 'Which license?', about: '', question: '', options: [{ label: 'MIT' }, { label: 'Apache' }], recommended: 'MIT', sessionId: undefined, at: 5 },
      ],
      tracks: [{ id: 's-1', title: '', line: 'relay: waiting on CI', sessionId: undefined }],
      suggestions: [],
      updatedAt: 5,
    });
  });

  test('a digest whose every question is answered and nothing else is left shows nothing', () => {
    const metadata = lead({ questions: [question('relay')], tracks: [], news: [], suggestions: [], updatedAt: 5 }, [], ['relay@7']);
    expect(getLeadDigest(session(metadata))).toBeNull();
  });

  test('a child that copied its parent\'s lead mark is no lead and shows no digest', () => {
    const metadata = lead({ needsYou: [], now: ['x'], news: [], suggestions: [], updatedAt: 5 });
    expect(isLeadSession(session(metadata))).toBe(true);
    expect(isLeadSession({ ...session(metadata), parentID: 'ses_lead' })).toBe(false);
    expect(getLeadDigest({ ...session(metadata), parentID: 'ses_lead' })).toBeNull();
  });

  test('records a dismissal once, keeps the digest, and leaves a session that is no lead alone', () => {
    const digest = { needsYou: [], now: ['x'], news: [], suggestions: ['Drop v1'], updatedAt: 5 };
    expect(withDismissedSuggestions(lead(digest, ['Drop v1', 'Old']), ['drop v1', 'Speed up CI'])).toEqual(lead(digest, ['Old', 'drop v1', 'Speed up CI']));
    expect(withDismissedSuggestions({ openchamber: {} }, ['x'])).toEqual({ openchamber: {} });
  });

  test('reads a child\'s own report and ignores one with an unknown state', () => {
    const child = (report: Metadata) => session({ openchamber: { report } });
    expect(readSessionReport(child({ state: 'waiting', summary: 'CI', waitingFor: 'CI run', minutes: 20, at: 3 })))
      .toEqual({ state: 'waiting', summary: 'CI', waitingFor: 'CI run', minutes: 20, question: undefined, at: 3 });
    expect(readSessionReport(child({ state: 'thinking', summary: '', at: 3 }))).toBeNull();
    expect(readSessionReport(session({}))).toBeNull();
  });
});

describe('lead avatar', () => {
  test('a lead without a pick shows the face derived from its mark; a child and an ordinary session show none', () => {
    const metadata = lead({ needsYou: [], now: [], news: [], suggestions: [], updatedAt: 5 });
    expect(getLeadAvatar(session(metadata))).toEqual({ ...derivedLeadAvatar(1), directory: '/repo', at: 1 });
    expect(getLeadAvatar({ ...session(metadata), parentID: 'ses_lead' })).toBeNull();
    expect(getLeadAvatar(session({}))).toBeNull();
  });

  test('a pick lands whole on the mark it was made for, and no color reads back as no color', () => {
    const digest = { needsYou: [], now: ['x'], news: [], suggestions: [], updatedAt: 5 };
    const before: Metadata = { openchamber: { pinned: true, lead: { at: 1, digest, dismissed: ['Old'], answered: ['relay@7'], future: 'kept' } } };
    const after = withLeadAvatar(before, 1, { icon: 'cat', color: null });
    expect(after).toEqual({ openchamber: { pinned: true, lead: { at: 1, digest, dismissed: ['Old'], answered: ['relay@7'], future: 'kept', avatar: { icon: 'cat', color: 'none' } } } });
    expect(getLeadAvatar(session(after))).toEqual({ icon: 'cat', color: null, directory: '/repo', at: 1 });
    expect(withLeadAvatar(before, 2, { icon: 'cat', color: 'type' })).toBe(before);
    expect(withLeadAvatar({ openchamber: {} }, 1, { icon: 'cat', color: null })).toEqual({ openchamber: {} });
    const external = { icon: 'fixtures:pixel:cat', color: '#0e8294' };
    const remote = { ...session(withLeadAvatar(before, 1, external)), directory: '/nodes/123456789abc/repo' };
    expect(getLeadAvatar(remote)).toEqual({ ...external, directory: remote.directory, at: 1 });
  });

  test('turning a lead back into an ordinary session and into a lead again starts from a fresh face', () => {
    const picked = withLeadAvatar({ openchamber: { lead: { at: 1 } } }, 1, { icon: 'cat', color: 'function' });
    const again = withSessionLead(withSessionLead(picked, false, 2), true, 3);
    expect(getLeadAvatar(session(again))).toEqual({ ...derivedLeadAvatar(3), directory: '/repo', at: 3 });
  });
});

describe('lead reply', () => {
  test('reads a single answer sent before replies were batched, and a batch from before notes', () => {
    expect(leadReplySchema.parse({ question: 'Which license?', answer: 'MIT' })).toEqual({ answers: [{ question: 'Which license?', answer: 'MIT' }], suggestions: [] });
    const batch = { answers: [{ question: 'Which license?', answer: 'MIT' }], suggestions: [{ item: 'Speed up CI', accepted: true }] };
    expect(leadReplySchema.parse(batch)).toEqual(batch);
  });

  test('an answer carries a pick, a note or both, and one with neither is no answer', () => {
    const answers = [{ id: 'relay', question: 'Relay', answer: 'Keep', note: 'until v3' }, { id: 'license', question: 'License', note: 'ask legal' }];
    expect(leadReplySchema.parse({ answers, suggestions: [] })).toEqual({ answers, suggestions: [] });
    expect(leadReplySchema.safeParse({ answers: [{ id: 'relay', question: 'Relay' }], suggestions: [] }).success).toBe(false);
  });

  test('tells the lead each answer by title with the pick and the note, and that answered questions left the queue', () => {
    expect(leadReplyText({ answers: [
      { id: 'relay', question: 'Relay', answer: 'Keep', note: 'until v3' },
      { id: 'license', question: 'License', note: 'ask legal' },
    ], suggestions: [] })).toBe([
      'The user replied to your digest.',
      'Answers to your questions:\n- Question: Relay\n  Picked: Keep\n  Their note: until v3\n- Question: License\n  No option picked.\n  Their note: ask legal',
      'The answered questions have left the queue in your digest.',
    ].join('\n\n'));
  });

  test('tells the lead accepted suggestions join its queue behind the work in progress, and leaves out empty sections', () => {
    const text = leadReplyText({ answers: [], suggestions: [{ item: 'Speed up CI', accepted: true }, { item: 'Drop v1', accepted: false }] });
    expect(text).not.toContain('Answers to your questions');
    expect(text).not.toContain('left the queue');
    expect(text).toContain('join your queue');
    expect(text).toContain('keep the work in progress going first.\n- Speed up CI');
    expect(text).toContain('do not offer them again.\n- Drop v1');
  });
});

describe('a lead with an open question', () => {
  const asking = (answered?: string[]) => session(lead({ questions: [question('relay')], updatedAt: 10 }, [], answered));

  test('counts until that asking of the question is answered, and again once it is asked anew', () => {
    expect(hasOpenLeadQuestion(asking())).toBe(true);
    expect(hasOpenLeadQuestion(asking(['relay@7']))).toBe(false);
    expect(hasOpenLeadQuestion(asking(['relay@3']))).toBe(true);
  });

  test('leaves out archived leads, subsessions, ordinary sessions and leads with only news', () => {
    expect(hasOpenLeadQuestion({ ...asking(), time: { created: 1, updated: 1, archived: 2 } })).toBe(false);
    expect(hasOpenLeadQuestion({ ...asking(), parentID: 'ses_parent' })).toBe(false);
    expect(hasOpenLeadQuestion(session({}))).toBe(false);
    expect(hasOpenLeadQuestion(session(lead({ news: ['Merged'], updatedAt: 10 })))).toBe(false);
    expect(hasOpenLeadQuestion(null)).toBe(false);
  });
});
