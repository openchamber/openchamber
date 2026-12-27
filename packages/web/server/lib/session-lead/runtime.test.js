import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLeadActions } from './actions.js';
import { createLeadBriefEntry } from './brief-entry.js';
import { createLeadBriefStore } from './brief-store.js';
import { createLeadHandover } from './handover.js';
import { LEAD_BOT_KEYS, LEAD_COLOR_KEYS, LEAD_HEX_COLOR, LEAD_NO_COLOR, parseDigestInput, readLead } from './metadata.js';
import { LEAD_BOT_KEYS as UI_LEAD_BOT_KEYS, LEAD_COLOR_KEYS as UI_LEAD_COLOR_KEYS, LEAD_NO_COLOR as UI_LEAD_NO_COLOR } from '../../../../ui/src/lib/leadAvatar.ts';
import { isHexColor } from '../../../../ui/src/lib/colorPresets.ts';
import { mergeMetadataPatch } from '../openchamber-sessions/session-metadata-store.js';
import { createSessionLeadRuntime, SLEEP_COMPACTION_MIN_TOKENS } from './runtime.js';
import { createArchiveStore } from '../openchamber-sessions/archive-store.js';
import { createSessionArchive } from '../openchamber-sessions/session-archive.js';
import { guardOpenCodeFetch } from '../opencode-trust/fetch-guard.js';
import { createQuietCompaction } from '../event-stream/quiet-compaction.js';

const createError = (message, status) => Object.assign(new Error(message), { status });
const LEAD = { openchamber: { lead: { at: 1 } } };

const temporaryDirectories = [];
const dataDir = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'lead-test-'));
  temporaryDirectories.push(directory);
  return directory;
};
afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const ABOUT = 'The relay that carries chat traffic between the phone and the desktop app; we are replacing its protocol.';
const question = (id, extra = {}) => ({
  id,
  title: 'Keep the old relay protocol?',
  about: ABOUT,
  question: 'Do phones on the old app keep working until 2.5?',
  options: [{ label: 'Yes, until 2.5', effect: 'Old phones keep connecting' }, { label: 'Drop it now' }],
  recommended: 'Yes, until 2.5',
  ...extra,
});

describe('lead digest input', () => {
  it('reads lists, JSON-encoded lists and one item per line', () => {
    const parsed = parseDigestInput({
      questions: JSON.stringify([{ ...question('relay'), options: ['Yes, until 2.5', 'Drop it now'], sessionId: 'ses_a' }]),
      tracks: [{ id: 'git', title: 'Git panel', line: '6 of 9 modules moved', sessionId: 'ses_b' }, { id: 'old', close: true }],
      news: '- relay landed\n\n- mobile green',
    });
    expect(parsed).toEqual({ changes: {
      questions: [{ ...question('relay'), options: [{ label: 'Yes, until 2.5' }, { label: 'Drop it now' }], sessionId: 'ses_a' }],
      tracks: [{ id: 'git', title: 'Git panel', line: '6 of 9 modules moved', sessionId: 'ses_b' }, { id: 'old', close: true }],
      news: ['relay landed', 'mobile green'],
      suggestions: null,
    } });
    expect(parseDigestInput({ suggestions: [] })).toMatchObject({ changes: { suggestions: [] } });
    expect(parseDigestInput({ news: '[not json' })).toEqual({ error: 'news must be a list of strings' });
  });

  it('refuses a question a reader who was not there could not answer, and says what to fix', () => {
    const refusal = (extra) => parseDigestInput({ questions: [question('relay', extra)] }).error;
    expect(refusal({ about: undefined })).toContain('which part of the product');
    expect(refusal({ about: 'The relay protocol' })).toContain('at least 40');
    expect(refusal({ options: [{ label: 'Yes' }] })).toContain('at least 2 options');
    expect(refusal({ options: ['a', 'b', 'c', 'd', 'e', 'f'], recommended: undefined })).toContain('at most 5 options');
    expect(refusal({ recommended: 'Maybe' })).toContain('one of its option labels');
    expect(refusal({ title: 'x'.repeat(181) })).toContain('the limit is 120');
    expect(refusal({ about: 'x'.repeat(1201) })).toContain('the limit is 800');
    expect(refusal({ question: 'x'.repeat(451) })).toContain('the limit is 300');
    expect(refusal({ options: [{ label: 'x'.repeat(91) }, { label: 'b' }], recommended: undefined })).toContain('the limit is 60');
    expect(refusal({ options: [{ label: 'a', effect: 'x'.repeat(401) }, { label: 'b' }], recommended: undefined })).toContain('the limit is 200');
    expect(parseDigestInput({ questions: [question('Relay protocol')] }).error).toContain('is not an id');
    expect(parseDigestInput({ questions: [question('relay'), { id: 'relay', close: true }] }).error).toContain('named twice');
    expect(parseDigestInput({ tracks: [{ id: 'git', title: 'x'.repeat(91), line: 'a' }] }).error).toContain('the limit is 60');
    expect(parseDigestInput({ tracks: [{ id: 'git', title: 'Git panel', line: 'x'.repeat(301) }] }).error).toContain('the limit is 200');
    expect(parseDigestInput({ tracks: [{ id: 'git', text: 'Git panel: green' }] }).error).toContain('has no title');
    expect(parseDigestInput({ news: ['x'.repeat(601)] }).error).toContain('the limit is 400');
    expect(parseDigestInput({ suggestions: ['a', 'b', 'c', 'd'] }).error).toContain('at most 3');
  });

  it('reads a digest stored as lines as questions, tracks and dated news', () => {
    const stored = { needsYou: ['Keep it? Yes', { question: 'Drop v1?', options: ['Yes', 'No'], recommended: 'No' }], now: ['git: green', 'relay: review'], news: ['relay landed'], suggestions: ['Speed up CI'], updatedAt: 7 };
    const { digest } = readLead({ openchamber: { lead: { at: 1, digest: stored } } });
    expect(digest).toEqual({
      questions: [
        { id: expect.stringMatching(/^q-[a-z0-9]+$/), title: 'Keep it? Yes', about: '', question: '', options: [], at: 7 },
        { id: expect.stringMatching(/^q-[a-z0-9]+$/), title: 'Drop v1?', about: '', question: '', options: [{ label: 'Yes' }, { label: 'No' }], recommended: 'No', at: 7 },
      ],
      tracks: [{ id: 's-1', title: '', line: 'git: green' }, { id: 's-2', title: '', line: 'relay: review' }],
      news: [{ text: 'relay landed', at: 7 }],
      suggestions: ['Speed up CI'],
      updatedAt: 7,
    });
    expect(readLead({ openchamber: { lead: { at: 1, digest: stored } } }).digest.questions[0].id).toBe(digest.questions[0].id);
    expect(digest.questions[0].id).not.toBe(digest.questions[1].id);
  });
});

describe('lead actions', () => {
  const setup = async (metadata = LEAD, stored = metadata, hasAvailableIcon = async () => false) => {
    const briefs = createLeadBriefStore({ dataDir: await dataDir() });
    const writes = [];
    const state = { stored };
    const updateMetadata = vi.fn(async (_id, decide) => {
      const patch = decide(state.stored);
      if (patch) {
        writes.push(patch);
        state.stored = mergeMetadataPatch(state.stored, patch);
      }
      return { changed: patch !== null };
    });
    const handOver = vi.fn(async (sessionId, leadId) => ({ sessionId, leadId }));
    const actions = createLeadActions({
      getSession: async (id) => ({ id, directory: '/repo', metadata: state.stored === stored ? metadata : state.stored }),
      updateMetadata,
      hasAvailableIcon,
      briefs,
      handOver,
      createError,
      now: () => 42,
    });
    return { actions, briefs, updateMetadata, handOver, writes, state };
  };

  it('refuses a session that is not a lead and writes nothing', async () => {
    const { actions, updateMetadata } = await setup({});
    await expect(actions.execute('lead.digest', { news: ['x'] }, 'ses_plain')).rejects.toMatchObject({ status: 409 });
    await expect(actions.execute('lead.brief', { brief: '# Goal' }, 'ses_plain')).rejects.toMatchObject({ status: 409 });
    expect(updateMetadata).not.toHaveBeenCalled();
  });

  it('reads only the current lead document for the user, including strands without the storage marker', async () => {
    const { actions } = await setup();
    const read = () => actions.execute('lead.readBrief', { sessionId: 'ses_lead' }, null);
    await expect(actions.execute('lead.readBrief', { sessionId: 'ses_lead' }, 'ses_plain')).rejects.toMatchObject({ status: 403 });
    const plain = await setup({});
    await expect(plain.actions.execute('lead.readBrief', { sessionId: 'ses_plain' }, null)).rejects.toMatchObject({ status: 409 });
    expect(await read()).toEqual({ sessionId: 'ses_lead', brief: null });
    await actions.execute('lead.brief', { brief: '# Goal', strands: [{ id: 'review', text: 'Check **mobile**' }] }, 'ses_lead');
    const { brief } = await read();
    expect(brief).toContain('# Goal');
    expect(brief).toContain('### review\n\nCheck **mobile**');
    expect(brief).not.toContain('<!--');
    await actions.execute('lead.brief', { brief: '# Updated', strands: [{ id: 'review', close: true }] }, 'ses_lead');
    expect((await read()).brief.trim()).toBe('# Updated');
  });

  it('keeps the brief in its file, within the limit', async () => {
    const { actions, briefs } = await setup();
    const missing = await actions.execute('lead.brief', {}, 'ses_lead');
    expect(missing).toMatchObject({ brief: '', empty: true });
    expect(missing).not.toHaveProperty('file');
    const saved = await actions.execute('lead.brief', { brief: '  # Goal\n\nShip it  ' }, 'ses_lead');
    expect(saved).toMatchObject({ saved: true, length: 15 });
    expect(await fs.readFile(saved.file, 'utf8')).toBe('# Goal\n\nShip it\n');
    expect(await actions.execute('lead.brief', {}, 'ses_lead')).toMatchObject({ file: saved.file });
    await expect(actions.execute('lead.brief', { brief: 'x'.repeat(14_001) }, 'ses_lead')).rejects.toMatchObject({ status: 400 });
    expect(await briefs.read('ses_lead')).toBe('# Goal\n\nShip it\n');
  });

  it('changes parts of the brief in order, and saves nothing when one edit does not fit', async () => {
    const { actions, briefs } = await setup();
    await expect(actions.execute('lead.brief', { edits: [{ find: 'Ship', replace: 'Land' }] }, 'ses_lead')).rejects.toMatchObject({ status: 409 });
    await actions.execute('lead.brief', { brief: '# Goal\n\nShip it\n\n## Rules\n\n- tests first' }, 'ses_lead');
    await actions.execute('lead.brief', { edits: '[{"find":"Ship it","replace":"Ship it by Friday"},{"find":"- tests first","replace":"- tests first\\n- no new deps"}]' }, 'ses_lead');
    expect(await briefs.read('ses_lead')).toBe('# Goal\n\nShip it by Friday\n\n## Rules\n\n- tests first\n- no new deps\n');
    for (const edits of [[{ find: 'Friday', replace: 'Monday' }, { find: 'missing', replace: 'x' }], [{ find: 'i', replace: 'I' }]]) {
      await expect(actions.execute('lead.brief', { edits }, 'ses_lead')).rejects.toMatchObject({ status: 409 });
    }
    await expect(actions.execute('lead.brief', { brief: '# New', edits: [] }, 'ses_lead')).rejects.toMatchObject({ status: 400 });
    expect(await briefs.read('ses_lead')).toContain('by Friday');
  });

  it('sets, replaces and closes a strand by its id and leaves the rest of the brief as it is', async () => {
    const { actions, briefs } = await setup();
    const legacy = '# Goal\n\nShip it\n\n## Strands\n\n### old heading\n\n- notes\n';
    await briefs.write('ses_lead', legacy);
    expect(await actions.execute('lead.brief', {}, 'ses_lead')).toMatchObject({ brief: legacy, strands: [] });
    const added = await actions.execute('lead.brief', { strands: [{ id: 'relay', text: 'Land the relay\n(ses_a)' }, { id: 'ci', text: 'Green main' }] }, 'ses_lead');
    expect(added.strands).toEqual({ added: ['relay', 'ci'], replaced: [], closed: [] });
    expect(await fs.readFile(added.file, 'utf8')).toContain('### relay\n\nLand the relay\n(ses_a)');
    const changed = await actions.execute('lead.brief', { edits: [{ find: 'Ship it', replace: 'Ship it whole' }], strands: '[{"id":"ci","text":"Green, waits on the VM"},{"id":"relay","close":true}]' }, 'ses_lead');
    expect(changed.strands).toEqual({ added: [], replaced: ['ci'], closed: ['relay'] });
    expect(await actions.execute('lead.brief', {}, 'ses_lead')).toMatchObject({
      brief: expect.stringContaining(legacy.trim().replace('Ship it', 'Ship it whole')),
      strands: [{ id: 'ci', text: 'Green, waits on the VM' }],
    });
    await actions.execute('lead.brief', { edits: [{ find: '- notes\n', replace: '- no notes\n' }] }, 'ses_lead');
    await actions.execute('lead.brief', { brief: '# New goal' }, 'ses_lead');
    expect((await actions.execute('lead.brief', {}, 'ses_lead')).strands).toEqual([{ id: 'ci', text: 'Green, waits on the VM' }]);
    await actions.execute('lead.brief', { strands: [{ id: 'ci', close: true }] }, 'ses_lead');
    expect(await briefs.read('ses_lead')).toBe('# New goal\n');
  });

  it('refuses a strand that is a history, a heading or named twice, and saves nothing of the call', async () => {
    const { actions, briefs } = await setup();
    await actions.execute('lead.brief', { brief: '# Goal', strands: [{ id: 'ci', text: 'Green main' }] }, 'ses_lead');
    const before = await briefs.read('ses_lead');
    for (const strands of [
      [{ id: 'ci', text: 'x'.repeat(901) }], [{ id: 'ci', text: 'a\n### other\nb' }], [{ id: 'CI run', text: 'a' }], [{ id: 'ci', text: ' ' }],
      [{ id: 'ci', text: 'a' }, { id: 'ci', close: true }],
    ]) {
      await expect(actions.execute('lead.brief', { strands }, 'ses_lead')).rejects.toMatchObject({ status: 409 });
    }
    await expect(actions.execute('lead.brief', { brief: before }, 'ses_lead')).rejects.toThrow('Leave the Strands section out');
    expect(await briefs.read('ses_lead')).toBe(before);
  });

  it('keeps what the user wrote by hand into the strands of the file', async () => {
    const { actions, briefs } = await setup();
    await actions.execute('lead.brief', { brief: '# Goal', strands: [{ id: 'ci', text: 'Green main' }] }, 'ses_lead');
    const stored = await briefs.read('ses_lead');
    await briefs.write('ses_lead', stored.replace('## Strands\n', '## Strands\n\nFirst CI\n') + '\n### My note\nby hand\n');
    await actions.execute('lead.brief', { strands: [{ id: 'relay', text: 'Land it' }] }, 'ses_lead');
    const read = await actions.execute('lead.brief', {}, 'ses_lead');
    expect(read.strands).toEqual([{ id: 'ci', text: 'Green main' }, { id: 'relay', text: 'Land it' }]);
    expect(read.brief).toMatch(/^# Goal\s+First CI\s+### My note\nby hand\s*$/);
    await actions.execute('lead.brief', { strands: [{ id: 'ci', close: true }] }, 'ses_lead');
    expect(await briefs.read('ses_lead')).toContain('### My note\nby hand');
  });

  it('says how full the brief is on every write, and asks to condense well before the limit', async () => {
    const { actions } = await setup();
    const small = await actions.execute('lead.brief', { brief: '# Goal', strands: [{ id: 'a', text: 'x' }, { id: 'b', text: 'xxx' }] }, 'ses_lead');
    expect(small).toMatchObject({ full: '1%', largestStrands: [{ id: 'b', length: 3 }, { id: 'a', length: 1 }] });
    expect(small).not.toHaveProperty('note');
    expect((await actions.execute('lead.brief', { brief: 'x'.repeat(9_000) }, 'ses_lead')).note).toContain('Condense it now');
  });

  it('refuses a field it does not have, names it, and saves nothing', async () => {
    const { actions, briefs, writes } = await setup();
    await expect(actions.execute('lead.brief', { text: '# Goal' }, 'ses_lead')).rejects.toThrow('lead.brief has no text; it takes brief, edits, strands.');
    await expect(actions.execute('lead.brief', { brief: '# Goal', body: 'more' }, 'ses_lead')).rejects.toMatchObject({ status: 400 });
    expect(await briefs.read('ses_lead')).toBeNull();
    await actions.execute('lead.brief', { action: 'lead.brief', brief: '# Goal', sessionId: 'ses_lead', directory: '/repo', title: '', all: false, args: {}, carry: [] }, 'ses_lead');
    await expect(actions.execute('lead.digest', { news: ['x'], summary: 'y' }, 'ses_lead')).rejects.toThrow('lead.digest has no summary; it takes questions, tracks, news, suggestions. Nothing');
    await expect(actions.execute('lead.digest', { needsYou: ['Keep it?'], now: ['git: green'] }, 'ses_lead')).rejects.toThrow(/has no needsYou, now; .*goes in questions.*goes in tracks.*Nothing was saved\.$/);
    expect(writes).toEqual([]);
  });

  it('refuses strands in a digest call and points to tracks', async () => {
    const { actions, writes } = await setup();
    await expect(actions.execute('lead.digest', { strands: [{ id: 'ci', title: 'CI', line: 'Green' }] }, 'ses_lead'))
      .rejects.toThrow(/lead\.digest has no strands; .*Digest rows go in tracks\. strands belongs to lead\.brief\./);
    expect(writes).toEqual([]);
  });

  it('hands a session to a lead only for the user, never for an agent', async () => {
    const { actions, handOver } = await setup();
    await expect(actions.execute('lead.handover', { sessionId: 'ses_old', leadId: 'ses_lead' }, 'ses_agent')).rejects.toMatchObject({ status: 403 });
    expect(handOver).not.toHaveBeenCalled();
    await actions.execute('lead.handover', { sessionId: 'ses_old', leadId: 'ses_lead' }, null);
    expect(handOver).toHaveBeenCalledWith('ses_old', 'ses_lead');
  });

  it('refuses a digest until the lead wrote its brief', async () => {
    const { actions, writes } = await setup();
    await expect(actions.execute('lead.digest', { news: ['git: green'] }, 'ses_lead')).rejects.toMatchObject({ status: 409, message: expect.stringContaining('lead.brief first') });
    expect(writes).toEqual([]);
  });

  const digestOf = (state) => readLead(state.stored).digest;

  it('sets, replaces and closes questions and tracks by id and leaves the rest of the digest as it is', async () => {
    const { actions, briefs, state, updateMetadata } = await setup();
    await briefs.write('ses_lead', '# Goal\n');
    expect(await actions.execute('lead.digest', {}, 'ses_lead')).toEqual({ sessionId: 'ses_lead', empty: true, digest: null });
    const first = await actions.execute('lead.digest', {
      questions: [question('relay'), question('models', { title: 'Which models do the work?' })],
      tracks: [{ id: 'git', title: 'Git panel', line: '6 of 9 modules moved', sessionId: 'ses_b' }, { id: 'ci', title: 'CI', line: 'Green on main' }],
      suggestions: ['Speed up CI'],
    }, 'ses_lead');
    expect(first).toEqual({ sessionId: 'ses_lead', saved: true, questions: ['relay', 'models'], tracks: ['git', 'ci'], news: 0 });
    const second = await actions.execute('lead.digest', {
      questions: [{ id: 'models', close: true }, question('relay', { title: 'Keep the old relay protocol for old phones?' })],
      tracks: '[{"id":"ci","close":true},{"id":"git","title":"Git panel","line":"All 9 modules moved"}]',
    }, 'ses_lead');
    expect(second).toMatchObject({ questions: ['relay'], tracks: ['git'] });
    expect(digestOf(state)).toEqual({
      questions: [{ ...question('relay', { title: 'Keep the old relay protocol for old phones?' }), at: 42 }],
      tracks: [{ id: 'git', title: 'Git panel', line: 'All 9 modules moved' }],
      news: [],
      suggestions: ['Speed up CI'],
      updatedAt: 42,
    });
    const writes = updateMetadata.mock.calls.length;
    expect(await actions.execute('lead.digest', {}, 'ses_lead')).toEqual({ sessionId: 'ses_lead', empty: false, digest: digestOf(state) });
    expect(updateMetadata.mock.calls.length).toBe(writes);
  });

  it('keeps squad links under the stored key earlier versions read and shows them to the lead as squadIds', async () => {
    const { actions, briefs, state } = await setup();
    await briefs.write('ses_lead', '# Goal\n');
    const track = { id: 'ship', title: 'Release', line: 'Building' };
    await actions.execute('lead.digest', { tracks: [{ ...track, squadIds: ['squad_1'] }] }, 'ses_lead');
    expect(digestOf(state).tracks).toEqual([{ ...track, poolIds: ['pool_1'] }]);
    expect((await actions.execute('lead.digest', {}, 'ses_lead')).digest.tracks).toEqual([{ ...track, squadIds: ['squad_1'] }]);
  });

  it('keeps the time a question was first asked when it is replaced', async () => {
    let clock = 10;
    const { briefs, state } = await setup();
    const actions = createLeadActions({
      getSession: async (id) => ({ id, directory: '/repo', metadata: state.stored }),
      updateMetadata: async (_id, decide) => {
        const patch = decide(state.stored);
        if (patch) state.stored = mergeMetadataPatch(state.stored, patch);
        return { changed: patch !== null };
      },
      briefs,
      handOver: async () => ({}),
      createError,
      now: () => clock,
    });
    await briefs.write('ses_lead', '# Goal\n');
    await actions.execute('lead.digest', { questions: [question('relay')], news: ['Relay landed'] }, 'ses_lead');
    clock = 20;
    await actions.execute('lead.digest', { questions: [question('relay'), question('models')], news: ['relay  landed', 'Mobile is green'] }, 'ses_lead');
    expect(digestOf(state)).toMatchObject({
      questions: [{ id: 'relay', at: 10 }, { id: 'models', at: 20 }],
      news: [{ text: 'Relay landed', at: 10 }, { text: 'Mobile is green', at: 20 }],
      updatedAt: 20,
    });
    clock = 30;
    await actions.execute('lead.digest', { questions: [question('relay', { recommended: 'Drop it now' })] }, 'ses_lead');
    expect(digestOf(state).questions).toMatchObject([{ id: 'relay', recommended: 'Drop it now', at: 30 }, { id: 'models', at: 20 }]);
  });

  it('appends news without repeating a stored line and keeps the newest 30', async () => {
    const { actions, briefs, state } = await setup();
    await briefs.write('ses_lead', '# Goal\n');
    await actions.execute('lead.digest', { news: Array.from({ length: 29 }, (_, index) => `Change ${index + 1} landed`) }, 'ses_lead');
    const result = await actions.execute('lead.digest', { news: ['change 3  LANDED', 'Change 30 landed', 'Change 31 landed', 'Change 31 landed'] }, 'ses_lead');
    expect(result.news).toBe(30);
    const texts = digestOf(state).news.map(({ text }) => text);
    expect(texts[0]).toBe('Change 2 landed');
    expect(texts.slice(-2)).toEqual(['Change 30 landed', 'Change 31 landed']);
  });

  it('refuses a queue over its limit, and saves nothing of the call', async () => {
    const { actions, briefs, state, writes } = await setup();
    await briefs.write('ses_lead', '# Goal\n');
    const many = (count, from = 0) => Array.from({ length: count }, (_, index) => `item-${from + index}`);
    await actions.execute('lead.digest', { questions: many(12).map((id) => question(id)), tracks: many(20).map((id) => ({ id, title: 'Git panel', line: 'Moved' })) }, 'ses_lead');
    const before = digestOf(state);
    for (const [input, message] of [
      [{ news: ['Landed'], questions: [question('one-more')] }, 'at most 12'],
      [{ news: ['Landed'], tracks: [{ id: 'one-more', title: 'CI', line: 'Green' }] }, 'at most 20'],
      [{ news: ['Landed'], questions: [question('item-0', { about: 'short' })] }, 'Nothing was saved'],
    ]) {
      await expect(actions.execute('lead.digest', input, 'ses_lead')).rejects.toThrow(message);
    }
    expect(writes).toHaveLength(1);
    expect(digestOf(state)).toEqual(before);
    await actions.execute('lead.digest', { questions: [{ id: 'item-0', close: true }, question('one-more')] }, 'ses_lead');
    expect(digestOf(state).questions).toHaveLength(12);
  });

  it('takes a close of something already gone, and a track change that names only what changed', async () => {
    const { actions, briefs, state } = await setup();
    await briefs.write('ses_lead', '# Goal\n');
    await actions.execute('lead.digest', { tracks: [{ id: 'git', title: 'Git panel', line: 'Moved', sessionId: 'ses_a' }] }, 'ses_lead');
    await actions.execute('lead.digest', { questions: [{ id: 'gone', close: true }], tracks: [{ id: 'gone', close: true }, { id: 'git', line: 'Tested' }] }, 'ses_lead');
    expect(digestOf(state).tracks).toEqual([{ id: 'git', title: 'Git panel', line: 'Tested', sessionId: 'ses_a' }]);
    await expect(actions.execute('lead.digest', { tracks: [{ id: 'new', line: 'Started' }] }, 'ses_lead')).rejects.toThrow('has no title');
    const saved = await actions.execute('lead.brief', { strands: [{ id: 'gone', close: true }] }, 'ses_lead');
    expect(saved.strands).toMatchObject({ closed: [], notOpen: ['gone'] });
  });

  it('drops the revision of a question the user answered, and an answer to an older revision hides nothing', async () => {
    const stored = { questions: ['relay', 'models', 'ci', 'docs'].map((id) => ({ ...question(id), at: 1 })), tracks: [], news: [], suggestions: [], updatedAt: 1 };
    const { actions, briefs, state } = await setup({ openchamber: { lead: { at: 1, digest: stored } } });
    await briefs.write('ses_lead', '# Goal\n');
    state.stored = mergeMetadataPatch(state.stored, { openchamber: { lead: { answered: ['relay@1', 'models@1', 'ci@0', 'gone@1'] } } });
    expect((await actions.execute('lead.digest', {}, 'ses_lead')).digest.questions.map(({ id }) => id)).toEqual(['ci', 'docs']);

    // models was answered and is asked again; docs changes before the answer to its old card lands.
    const result = await actions.execute('lead.digest', {
      questions: [question('models', { title: 'Which models now?' }), question('docs', { title: 'Which docs site?' }), question('ci')],
      news: ['Relay protocol decided'],
    }, 'ses_lead');
    expect(result).toMatchObject({ questions: ['models', 'ci', 'docs'], answeredRemoved: ['relay'], note: expect.stringContaining('answered') });
    expect(readLead(state.stored).answered).toEqual([]);
    expect(digestOf(state).questions.map(({ id, at }) => [id, at])).toEqual([['models', 42], ['ci', 1], ['docs', 42]]);

    state.stored = mergeMetadataPatch(state.stored, { openchamber: { lead: { answered: ['docs@1'] } } });
    expect((await actions.execute('lead.digest', {}, 'ses_lead')).digest.questions.map(({ id }) => id)).toEqual(['models', 'ci', 'docs']);
    const later = await actions.execute('lead.digest', { questions: [{ id: 'models', close: true }] }, 'ses_lead');
    expect(later).not.toHaveProperty('answeredRemoved');
    expect(later.questions).toEqual(['ci', 'docs']);
    expect(readLead(state.stored).answered).toEqual([]);
  });

  it('records answers for the user only, merges them with what is stored, and an unchanged card asked again after an answer shows again', async () => {
    const stored = { questions: ['relay', 'models', 'ci'].map((id) => ({ ...question(id), at: 1 })), tracks: [], news: [], suggestions: [], updatedAt: 1 };
    const { actions, briefs, state } = await setup({ openchamber: { lead: { at: 1, digest: stored } } });
    await briefs.write('ses_lead', '# Goal\n');
    await expect(actions.execute('lead.answer', { sessionId: 'ses_lead', add: ['relay@1'] }, 'ses_lead')).rejects.toMatchObject({ status: 403 });

    await actions.execute('lead.answer', { sessionId: 'ses_lead', add: ['relay@1', 'gone@1', 'ci@0'] }, null);
    await actions.execute('lead.answer', { sessionId: 'ses_lead', add: ['models@1'] }, null);
    expect(readLead(state.stored).answered).toEqual(['relay@1', 'models@1']);
    await actions.execute('lead.answer', { sessionId: 'ses_lead', remove: ['relay@1'] }, null);
    expect(readLead(state.stored).answered).toEqual(['models@1']);

    await actions.execute('lead.digest', { questions: [question('models')] }, 'ses_lead');
    expect(digestOf(state).questions.map(({ id, at }) => [id, at])).toEqual([['relay', 1], ['models', 42], ['ci', 1]]);
    expect((await actions.execute('lead.digest', {}, 'ses_lead')).digest.questions.map(({ id }) => id)).toEqual(['relay', 'models', 'ci']);
  });

  it('writes the face the user picked whole, for the mark they saw, and keeps no color across a merge', async () => {
    const { actions, state, updateMetadata } = await setup({ openchamber: { lead: { at: 1, answered: ['relay@1'] } } });
    await expect(actions.execute('lead.avatar', { sessionId: 'ses_lead', at: 1, icon: 'cat', color: 'string' }, 'ses_lead')).rejects.toMatchObject({ status: 403 });
    for (const input of [{ icon: 'dragon', color: null }, { icon: 'cat', color: 'variable' }, { icon: 'cat', color: '#e548' }, { icon: 'cat' }]) {
      await expect(actions.execute('lead.avatar', { sessionId: 'ses_lead', at: 1, ...input }, null)).rejects.toMatchObject({ status: 400 });
    }
    expect(updateMetadata).not.toHaveBeenCalled();

    await actions.execute('lead.avatar', { sessionId: 'ses_lead', at: 1, icon: 'cat', color: 'string' }, null);
    await actions.execute('lead.avatar', { sessionId: 'ses_lead', at: 1, icon: 'cat', color: '#E5484D' }, null);
    expect(state.stored.openchamber.lead.avatar).toEqual({ icon: 'cat', color: '#e5484d' });
    await actions.execute('lead.avatar', { sessionId: 'ses_lead', at: 1, icon: 'bear', color: null }, null);
    expect(state.stored.openchamber.lead).toEqual({ at: 1, answered: ['relay@1'], avatar: { icon: 'bear', color: 'none' } });
    expect(readLead(state.stored).avatar).toEqual({ icon: 'bear', color: 'none' });

    await expect(actions.execute('lead.avatar', { sessionId: 'ses_lead', at: 2, icon: 'cat', color: 'type' }, null)).rejects.toMatchObject({ status: 409 });
    expect(state.stored.openchamber.lead.avatar).toEqual({ icon: 'bear', color: 'none' });
  });

  it('refuses a face for a session that is no lead and writes nothing', async () => {
    const { actions, updateMetadata } = await setup({});
    await expect(actions.execute('lead.avatar', { sessionId: 'ses_plain', at: 1, icon: 'cat', color: null }, null)).rejects.toMatchObject({ status: 409 });
    expect(updateMetadata).not.toHaveBeenCalled();
  });

  it('saves an available extension icon and keeps the choice when the pack becomes unavailable', async () => {
    let enabled = true;
    const { actions, state, writes } = await setup(LEAD, LEAD, async (extensionId, packId, iconId) =>
      enabled && extensionId === 'pokechamber' && packId === 'color' && iconId === 'Pikachu');
    const pick = (icon, at = 1) => actions.execute('lead.avatar', { sessionId: 'ses_lead', at, icon, color: null }, null);
    const icon = 'pokechamber:color:Pikachu';

    await expect(pick(icon, 2)).rejects.toMatchObject({ status: 409 });
    await expect(pick('pokechamber:color:Other')).rejects.toMatchObject({ status: 400 });
    await expect(pick('pokechamber:color:../Pikachu')).rejects.toMatchObject({ status: 400 });
    expect(writes).toHaveLength(0);
    await expect(pick(icon)).resolves.toEqual({ sessionId: 'ses_lead', avatar: { icon, color: null } });
    expect(readLead(state.stored).avatar).toEqual({ icon, color: 'none' });

    enabled = false;
    await expect(pick(icon)).rejects.toMatchObject({ status: 400 });
    expect(writes).toHaveLength(1);
    expect(readLead(state.stored).avatar).toEqual({ icon, color: 'none' });
  });

  it('keeps the saved avatar if the extension catalog cannot be read', async () => {
    const avatar = { icon: 'pokechamber:color:Pikachu', color: 'none' };
    const marked = { openchamber: { lead: { at: 1, avatar } } };
    const { actions, state, writes } = await setup(marked, marked, async () => { throw new Error('unreadable catalog'); });
    const pick = (icon) => actions.execute('lead.avatar', { sessionId: 'ses_lead', at: 1, icon, color: null }, null);

    await expect(pick('pokechamber:mono:Squirtle')).rejects.toMatchObject({ status: 503 });
    expect(writes).toHaveLength(0);
    expect(readLead(state.stored).avatar).toEqual(avatar);
    await expect(pick('cat')).resolves.toMatchObject({ avatar: { icon: 'cat' } });
  });

  it('offers the same bots and colors as the UI, and stores no color the way the UI reads it', () => {
    expect([...LEAD_BOT_KEYS]).toEqual([...UI_LEAD_BOT_KEYS]);
    expect([...LEAD_COLOR_KEYS]).toEqual([...UI_LEAD_COLOR_KEYS]);
    expect(LEAD_NO_COLOR).toBe(UI_LEAD_NO_COLOR);
    for (const color of ['#e5484d', '#ABCDEF', '#abc', 'e5484d', 'keyword']) expect(LEAD_HEX_COLOR.test(color)).toBe(isHexColor(color));
  });

  it('writes a digest stored as lines in the new shape on the next change', async () => {
    const legacy = { openchamber: { lead: { at: 1, digest: { needsYou: ['Keep it? Yes'], now: ['git: green'], news: ['relay landed'], suggestions: [], updatedAt: 7 } } } };
    const { actions, briefs, state } = await setup(legacy);
    await briefs.write('ses_lead', '# Goal\n');
    const result = await actions.execute('lead.digest', { tracks: [{ id: 's-1', close: true }, { id: 'git', title: 'Git panel', line: 'Green' }] }, 'ses_lead');
    expect(result).toMatchObject({ questions: [expect.stringMatching(/^q-/)], tracks: ['git'], news: 1 });
    expect(state.stored.openchamber.lead.digest).not.toHaveProperty('needsYou');
    expect(state.stored.openchamber.lead.digest).not.toHaveProperty('now');
    expect(digestOf(state)).toMatchObject({ questions: [{ title: 'Keep it? Yes', at: 7 }], tracks: [{ id: 'git' }], news: [{ text: 'relay landed', at: 7 }] });
  });

  it('filters what the user dismissed by the time the digest is written, not when the call began', async () => {
    const { actions, briefs, writes } = await setup(LEAD, { openchamber: { lead: { at: 1, dismissed: ['Speed up CI'] } } });
    await briefs.write('ses_lead', '# Goal\n');
    const result = await actions.execute('lead.digest', { suggestions: ['Speed up CI', 'Drop v1'] }, 'ses_lead');
    expect(writes[0].openchamber.lead.digest.suggestions).toEqual(['Drop v1']);
    expect(result.note).toContain('dismissed');
    expect(result.droppedFromSuggestions).toEqual(['Speed up CI']);
  });

  it('applies edits that arrive together one after the other', async () => {
    const { actions, briefs } = await setup();
    await actions.execute('lead.brief', { brief: '# Goal\n\nA\n\nB' }, 'ses_lead');
    await Promise.all([
      actions.execute('lead.brief', { edits: [{ find: 'A', replace: 'A1' }] }, 'ses_lead'),
      actions.execute('lead.brief', { edits: [{ find: 'B', replace: 'B1' }] }, 'ses_lead'),
    ]);
    expect(await briefs.read('ses_lead')).toBe('# Goal\n\nA1\n\nB1\n');
  });

  it('writes no digest once the user turned the lead back, or marked it again since', async () => {
    for (const stored of [{}, { openchamber: { lead: { at: 2 } } }]) {
      const { actions, briefs, writes } = await setup(LEAD, stored);
      await briefs.write('ses_lead', '# Goal\n');
      await expect(actions.execute('lead.digest', { news: ['x'] }, 'ses_lead')).rejects.toMatchObject({ status: 409 });
      expect(writes).toEqual([]);
    }
  });
});

describe('sleep compaction', () => {
  const setup = ({ metadata = LEAD, tokens = SLEEP_COMPACTION_MIN_TOKENS, busy = false, warm = false, revert = undefined, live = {}, model = { id: 'm', providerID: 'p', cacheLifetimeMs: 60_000, window: 1_000_000 }, brief = '# Goal\n', onContext = () => {}, onRecord = () => {}, onActive = () => {}, overlay = async () => null, archiveQueue = (_sessionId, work) => work(), wrapFetch = (upstream) => upstream, deadline = undefined, quietCompaction = undefined, turnEndedAt = undefined, trailing = [], failing = {}, listLeads = async () => [{ id: 'ses_lead', directory: '/repo' }], settings = async () => ({}) } = {}) => {
    const timers = [];
    const requests = [];
    const fetchImpl = vi.fn(async (url, init = {}) => {
      init.signal?.throwIfAborted();
      const route = new URL(String(url)).pathname;
      requests.push({ route, method: init.method ?? 'GET' });
      const json = (data) => new Response(JSON.stringify({ data }), { status: 200 });
      if (route === '/api/session/active') await onActive();
      if (route === '/api/session/active') return json(busy || live.busy ? { ses_lead: {} } : {});
      if (route === '/api/session/ses_lead') {
        const record = failing.session ? new Response('{}', { status: 503 }) : json({ id: 'ses_lead', revert, time: { archived: live.archived } });
        await onRecord();
        return record;
      }
      if (route.endsWith('/context') && failing.context) return new Response('{}', { status: 503 });
      if (route.endsWith('/context')) await onContext();
      if (route.endsWith('/context')) return json([{ type: 'user' }, { type: 'assistant', time: { created: 1, completed: turnEndedAt }, tokens: { input: tokens, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } }, ...trailing, ...(live.running ? [{ type: 'compaction', id: live.running, status: 'running' }] : [])]);
      if (route.endsWith('/compact')) {
        live.running = JSON.parse(init.body).id;
        return json({ id: live.running });
      }
      return new Response('{}', { status: 404 });
    });
    const briefs = { read: async () => (brief instanceof Error ? Promise.reject(brief) : brief), remove: vi.fn(async () => undefined) };
    const clearInherited = vi.fn(async () => ({ changed: true }));
    const quiet = quietCompaction ?? { mark: vi.fn(), unmark: vi.fn() };
    let clock = 1_000;
    let reads = 0;
    const runtime = createSessionLeadRuntime({
      briefs,
      readSessionMetadata: async () => (reads += 1, failing.metadata ? Promise.reject(new Error('503')) : { openchamber: { ...metadata.openchamber, lead: metadata.openchamber?.lead && { ...metadata.openchamber.lead, digest: { needsYou: ['Keep it? Yes'], now: ['git: green'], news: [], updatedAt: 1 } } } }),
      buildOpenCodeUrl: (route) => `http://opencode${route}`,
      getOpenCodeAuthHeaders: () => ({}),
      readModel: async () => (typeof model === 'function' ? model() : model),
      readSettings: settings,
      isSessionWarm: () => warm,
      listChildren: async () => [{ id: 'ses_child', title: 'Migrate git', status: { type: 'busy' } }],
      listLeads,
      readArchiveOverlay: overlay,
      inboxEmpty: async () => {
        if (failing.inbox) throw new Error('Inbox unavailable');
        return !live.waiting;
      },
      runInArchiveQueue: archiveQueue,
      quiet,
      clearInherited,
      fetchImpl: wrapFetch(fetchImpl),
      requestDeadline: deadline,
      now: () => clock,
      setTimer: (run, delay) => { timers.push({ run, delay }); return timers.length; },
      clearTimer: () => undefined,
    });
    const idle = async () => {
      runtime.processPayload({ type: 'session.idle', properties: { sessionID: 'ses_lead' } }, '/repo');
      await vi.waitFor(() => expect(timers.length).toBeGreaterThan(0), { interval: 1 });
    };
    const fire = async () => {
      clock += 90_000;
      await timers.at(-1).run();
    };
    const resume = async () => {
      await runtime.resumeSleep();
      await vi.waitFor(() => expect(timers.length).toBeGreaterThan(0), { interval: 1 });
    };
    return { runtime, requests, briefs, timers, idle, resume, fire, tick: (ms) => { clock += ms; }, now: () => clock, clearInherited, quiet, metadataReads: () => reads };
  };

  const held = () => {
    const reached = Promise.withResolvers();
    const read = Promise.withResolvers();
    const hold = () => {
      reached.resolve();
      return read.promise;
    };
    return { reached, read, hold };
  };
  const withArchiveService = async (entries, live, pushed = Promise.resolve()) => {
    const directory = await dataDir();
    await fs.writeFile(path.join(directory, 'sessions-archive.json'), JSON.stringify(entries));
    const store = createArchiveStore({ dataDir: directory });
    const order = [];
    const archive = createSessionArchive({
      store,
      openCode: {
        setArchived: async (_sessionID, archived) => {
          await pushed;
          order.push(archived ? 'archive' : 'restore');
          live.archived = archived ? 95_000 : undefined;
        },
        readArchivedAt: async () => live.archived ?? null,
        remove: async () => 'removed',
        stopShells: () => {},
      },
    });
    const queued = Promise.withResolvers();
    const archiveQueue = (sessionID, work) => {
      queued.resolve();
      return archive.runForSession(sessionID, work);
    };
    return { store, archive, order, queued: queued.promise, options: { live, overlay: () => store.getAll({ requireComplete: true }), archiveQueue } };
  };

  const guardedBy = (refusalFor, inner = (upstream) => upstream) => (upstream) => guardOpenCodeFetch({
    fetchImpl: inner(upstream),
    openCodeTrust: { refusalFor },
    buildOpenCodeUrl: (route) => `http://opencode${route}`,
    getOpenCodeAuthHeaders: () => ({}),
  });
  const trustHoldsPosts = (trust) => async ({ method }) => (method === 'POST' ? trust.hold().then(() => null) : null);

  const withQuiet = (options) => {
    const clock = { now: () => 0 };
    const quietCompaction = createQuietCompaction({
      client: () => ({ session: { get: async () => ({ time: { idle: 1 } }), view: async () => undefined } }),
      now: () => clock.now(),
    });
    const run = setup({ ...options, quietCompaction });
    clock.now = run.now;
    return { run, quietCompaction };
  };

  it('retries an incomplete inventory without arming compaction from it', async () => {
    const listLeads = vi.fn()
      .mockRejectedValueOnce(new Error('second page unavailable'))
      .mockResolvedValue([{ id: 'ses_lead', directory: '/repo' }]);
    const { runtime, timers, requests } = setup({ listLeads });
    await runtime.resumeSleep();
    expect(requests).toEqual([]);
    expect(timers).toHaveLength(1);
    await timers[0].run();
    await vi.waitFor(() => expect(timers).toHaveLength(2), { interval: 1 });
    expect(listLeads).toHaveBeenCalledTimes(2);
    expect(requests).toEqual([{ route: '/api/session/ses_lead/context', method: 'GET' }]);
  });

  it('discards an inventory that finishes from the previous connection', async () => {
    const previous = Promise.withResolvers();
    const listLeads = vi.fn().mockReturnValueOnce(previous.promise).mockResolvedValue([]);
    const { runtime, timers, metadataReads } = setup({ listLeads });
    const restoring = runtime.resumeSleep();
    const [signal] = listLeads.mock.calls[0];
    runtime.pauseResume();
    await runtime.resumeSleep();
    previous.resolve([{ id: 'ses_lead', directory: '/old-repo' }]);
    await restoring;
    expect(signal.aborted).toBe(true);
    expect(metadataReads()).toBe(0);
    expect(timers).toEqual([]);
  });

  it('picks up after a restart from when the last turn ended, through the same checks', async () => {
    const sleeper = setup({ turnEndedAt: 1_000 - 60_000 });
    await sleeper.resume();
    expect(sleeper.timers[0].delay).toBe(30_000);
    await sleeper.fire();
    expect(sleeper.requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });

    const longAsleep = setup({ turnEndedAt: 1_000 - 24 * 60 * 60_000 });
    await longAsleep.resume();
    expect(longAsleep.timers[0].delay).toBe(0);

    for (const options of [{ tokens: SLEEP_COMPACTION_MIN_TOKENS - 1 }, { warm: true }, { busy: true }, { revert: { messageID: 'msg_1' } }]) {
      const { requests, resume, fire } = setup({ ...options, turnEndedAt: 1 });
      await resume();
      await fire();
      expect(requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    }
  });

  it('compacts unless the user turned the setting off', async () => {
    const compacts = async (settings) => {
      const { requests, resume, fire } = setup({ settings, turnEndedAt: 1 });
      await resume();
      await fire();
      return requests.some((request) => request.route.endsWith('/compact'));
    };
    expect(await compacts(async () => ({}))).toBe(true);
    expect(await compacts(async () => ({ themeId: 'dark' }))).toBe(true);
    expect(await compacts(async () => ({ leadsAutoCompact: true }))).toBe(true);
    expect(await compacts(async () => ({ leadsAutoCompact: false }))).toBe(false);
  });

  it('skips a sleep whose settings read failed, before any other read, and lets the next readable read decide', async () => {
    const settings = vi.fn().mockRejectedValueOnce(new Error('Cannot read settings.json')).mockResolvedValue({});
    const run = setup({ settings, turnEndedAt: 1 });
    await run.resume();
    await run.fire();
    expect(run.requests).toEqual([{ route: '/api/session/ses_lead/context', method: 'GET' }]);
    run.runtime.processPayload({ type: 'session.idle', properties: { sessionID: 'ses_lead' } }, '/repo');
    await vi.waitFor(() => expect(run.timers).toHaveLength(2), { interval: 1 });
    await run.fire();
    expect(run.requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });
  });

  it('counts from the newest of the idle it saw and the last answer, also one that has no tokens', async () => {
    const seen = setup({ turnEndedAt: 1 });
    await seen.idle();
    seen.tick(30_000);
    await seen.runtime.resumeSleep();
    await vi.waitFor(() => expect(seen.timers).toHaveLength(2), { interval: 1 });
    expect(seen.timers[1].delay).toBe(60_000);

    const missed = setup({ turnEndedAt: 31_000 });
    await missed.idle();
    missed.tick(30_000);
    await missed.runtime.resumeSleep();
    await vi.waitFor(() => expect(missed.timers).toHaveLength(2), { interval: 1 });
    expect(missed.timers[1].delay).toBe(90_000);

    const failedStep = setup({ turnEndedAt: 1, trailing: [{ type: 'assistant', time: { created: 900, completed: 1_000 } }] });
    await failedStep.resume();
    expect(failedStep.timers[0].delay).toBe(90_000);
  });

  it('keeps a timer it cannot replace, and waits a full cache when the last answer cannot be read', async () => {
    const failing = {};
    const run = setup({ turnEndedAt: 1, failing });
    await run.idle();
    run.tick(30_000);
    failing.metadata = true;
    await run.runtime.resumeSleep();
    await vi.waitFor(() => expect(run.metadataReads()).toBe(2), { interval: 1 });
    failing.metadata = false;
    expect(run.timers).toHaveLength(1);
    await run.fire();
    expect(run.requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });

    const unreadable = setup({ turnEndedAt: 1, failing: { context: true } });
    await unreadable.idle();
    unreadable.tick(30_000);
    await unreadable.runtime.resumeSleep();
    await vi.waitFor(() => expect(unreadable.timers).toHaveLength(2), { interval: 1 });
    expect(unreadable.timers[1].delay).toBe(90_000);
  });

  it('asks to clear what a new child copied from its parent, and leaves a session without a parent or linked by metadata alone', async () => {
    const { runtime, clearInherited } = setup();
    const created = (info) => runtime.processPayload({ type: 'session.created', properties: { sessionID: 'ses_new', info } }, '/repo');
    created({ id: 'ses_new', metadata: { openchamber: { lead: { at: 1 } } } });
    expect(clearInherited).not.toHaveBeenCalled();
    created({ id: 'ses_new', parentID: 'ses_operator', metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_operator' } } });
    expect(clearInherited).not.toHaveBeenCalled();
    created({ id: 'ses_new', parentID: 'ses_lead' });
    expect(clearInherited).toHaveBeenCalledWith('ses_new', 'ses_lead', '/repo');
  });

  it('compacts an idle lead past its cache and answers the hook with its own note once', async () => {
    const { runtime, requests, timers, idle, fire, quiet } = setup();
    await idle();
    expect(timers[0].delay).toBe(90_000);
    await fire();
    expect(requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });
    expect(quiet.mark).toHaveBeenCalledWith('ses_lead');
    expect(quiet.unmark).not.toHaveBeenCalled();

    const summary = await runtime.sleepSummary('ses_lead', '/repo');
    expect(summary).toContain('session.messages for sessionId ses_lead');
    expect(summary).toContain('Keep it? Yes');
    expect(summary).toContain('Migrate git (ses_child): busy');
    expect(await runtime.sleepSummary('ses_lead', '/repo')).toBeNull();
  });

  it('leaves the summary to the model when the lead has no brief to wake up with, or it cannot be read', async () => {
    for (const brief of [null, Object.assign(new Error('EACCES'), { code: 'EACCES' })]) {
      const { runtime, requests, idle, fire } = setup({ brief });
      await idle();
      await fire();
      expect(requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });
      expect(await runtime.sleepSummary('ses_lead', '/repo')).toBeNull();
    }
  });

  it('leaves a small context, a warm session, a running one, a staged undo, an archived lead and a plain session to the model', async () => {
    for (const options of [{ tokens: SLEEP_COMPACTION_MIN_TOKENS - 1 }, { warm: true }, { busy: true }, { revert: { messageID: 'msg_1' } }, { live: { archived: 50_000 } }]) {
      const { runtime, requests, idle, fire } = setup(options);
      await idle();
      await fire();
      expect(requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
      expect(await runtime.sleepSummary('ses_lead', '/repo')).toBeNull();
    }
    const plain = setup({ metadata: {} });
    plain.runtime.processPayload({ type: 'session.idle', properties: { sessionID: 'ses_lead' } }, '/repo');
    await vi.waitFor(() => expect(plain.metadataReads()).toBe(1), { interval: 1 });
    await Promise.resolve();
    expect(plain.timers).toEqual([]);
  });

  it('waits an hour for a cache nobody describes and five minutes for a Claude one', async () => {
    const minutes = async (model) => {
      const { timers, idle } = setup({ model });
      await idle();
      return timers[0].delay / 60_000;
    };
    const unknown = { cacheLifetimeMs: null, window: null };
    expect(await minutes({ ...unknown, id: 'gpt-6', providerID: 'openai' })).toBe(60.5);
    expect(await minutes(null)).toBe(60.5);
    expect(await minutes({ ...unknown, id: 'anthropic/claude-opus', providerID: 'openrouter' })).toBe(5.5);
    expect(await minutes({ ...unknown, id: 'sonnet', family: 'claude-sonnet', providerID: 'gateway' })).toBe(5.5);
    expect(await minutes({ ...unknown, id: 'workhorse', modelID: 'claude-sonnet', providerID: 'gateway' })).toBe(5.5);
    expect(await minutes({ ...unknown, id: 'opus', providerID: 'claude-agent' })).toBe(5.5);
  });

  it('compacts a model with a small window at three quarters of it', async () => {
    const model = { id: 'm', providerID: 'p', cacheLifetimeMs: 60_000, window: 128_000 };
    for (const [tokens, compacts] of [[95_999, false], [96_000, true]]) {
      const { requests, idle, fire } = setup({ model, tokens });
      await idle();
      await fire();
      expect(requests.some((request) => request.route.endsWith('/compact'))).toBe(compacts);
    }
  });

  it('measures against the model the lead will wake up on', async () => {
    const at = (window) => ({ id: 'm', providerID: 'p', cacheLifetimeMs: 60_000, window });
    let current = at(128_000);
    const { requests, idle, fire } = setup({ model: () => current, tokens: 150_000 });
    await idle();
    current = at(1_000_000);
    await fire();
    expect(requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
  });

  it('waits again when the history has a turn it never saw, or the cache turns out longer than it thought', async () => {
    const otherServer = setup({ turnEndedAt: 1_000, trailing: [{ type: 'user', time: { created: 50_000 } }] });
    await otherServer.idle();
    await otherServer.fire();
    expect(otherServer.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    await vi.waitFor(() => expect(otherServer.timers).toHaveLength(2), { interval: 1 });
    expect(otherServer.timers[1].delay).toBe(49_000);

    let model = { id: 'fable', providerID: 'claude-agent', cacheLifetimeMs: null, window: null };
    const listLoading = setup({ model: () => model });
    await listLoading.idle();
    expect(listLoading.timers[0].delay).toBe(330_000);
    model = { ...model, cacheLifetimeMs: 60 * 60_000 };
    listLoading.tick(330_000);
    await listLoading.timers[0].run();
    expect(listLoading.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    await vi.waitFor(() => expect(listLoading.timers).toHaveLength(2), { interval: 1 });
    expect(listLoading.timers[1].delay).toBe(60 * 60_000 + 30_000 - 330_000);
  });

  it('stands down when a turn starts while it is checking', async () => {
    let runtime;
    const turnStarts = () => runtime.processPayload({ type: 'session.status', properties: { sessionID: 'ses_lead', status: { type: 'busy' } } }, '/repo');
    const run = setup({ onContext: turnStarts });
    runtime = run.runtime;
    await run.idle();
    await run.fire();
    expect(run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    expect(await run.runtime.sleepSummary('ses_lead', '/repo')).toBeNull();
  });

  it('leaves a quiet report for the next turn and compacts once that turn clears the inbox', async () => {
    const live = { waiting: true };
    const run = setup({ live });
    await run.idle();
    await run.fire();
    expect(run.requests.some(({ method }) => method === 'POST')).toBe(false);
    expect(run.quiet.unmark).toHaveBeenCalledWith('ses_lead');
    live.waiting = false;
    const previous = run.timers.length;
    await run.idle();
    await vi.waitFor(() => expect(run.timers.length).toBeGreaterThan(previous), { interval: 1 });
    await run.fire();
    expect(run.requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });
  });

  it('stands down when the lead is archived, also by dropping its legacy restore entry, or starts a turn during its last checks, or its record, inbox or archive file cannot be read, and leaves it unmarked', async () => {
    const archive = { type: 'session.archived', properties: { sessionID: 'ses_lead' } };
    const legacyFile = { ses_lead: null };
    const legacyRestore = { live: { archived: 50_000 }, overlay: async () => ({ ...legacyFile }) };
    const runs = [];
    for (const [holdAt, during, options = {}] of [
      ['mark', (live) => { live.archived = 95_000; }],
      ['record', (live) => { live.busy = true; }],
      ['last active read', (_live, runtime) => runtime.processPayload(archive, '/repo')],
      ['last active read', () => { delete legacyFile.ses_lead; }, legacyRestore],
    ]) {
      const live = options.live ?? {};
      const { reached, read, hold } = held();
      let activeReads = 0;
      const run = setup({
        ...options,
        live,
        onRecord: holdAt === 'record' ? hold : undefined,
        onActive: () => (holdAt === 'last active read' && (activeReads += 1) === 2 ? hold() : undefined),
      });
      if (holdAt === 'mark') run.quiet.mark.mockImplementationOnce(hold);
      await run.idle();
      const firing = run.fire();
      await reached.promise;
      during(live, run.runtime);
      read.resolve();
      await firing;
      runs.push(run);
    }

    for (const options of [{ failing: { session: true } }, { failing: { inbox: true } }, { overlay: async () => { throw new Error('Could not read the legacy session archive overlay'); } }]) {
      const run = setup(options);
      await run.idle();
      await run.fire();
      runs.push(run);
    }

    for (const run of runs) {
      expect(run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
      expect(run.quiet.unmark).toHaveBeenCalledTimes(run.quiet.mark.mock.calls.length);
    }
  });

  it('counts a lead the legacy archive file holds as archived over its record, and keeps the sleep of a lead archived and restored before its timer fires', async () => {
    const compacts = async (options) => {
      const { requests, idle, fire } = setup(options);
      await idle();
      await fire();
      return requests.some((request) => request.route.endsWith('/compact'));
    };
    expect(await compacts({ overlay: async () => ({ ses_lead: 50_000 }) })).toBe(false);
    expect(await compacts({ live: { archived: 50_000 }, overlay: async () => ({ ses_lead: null }) })).toBe(true);

    const archive = { type: 'session.archived', properties: { sessionID: 'ses_lead' } };
    const model = { id: 'm', providerID: 'p', cacheLifetimeMs: 60_000, window: 1_000_000 };
    for (const archivedWhile of ['arming', 'waiting']) {
      const reached = Promise.withResolvers();
      const read = Promise.withResolvers();
      const run = setup({ model: () => {
        reached.resolve();
        return archivedWhile === 'arming' ? read.promise : model;
      } });
      run.runtime.processPayload({ type: 'session.idle', properties: { sessionID: 'ses_lead' } }, '/repo');
      await reached.promise;
      if (archivedWhile === 'arming') {
        run.runtime.processPayload(archive, '/repo');
        read.resolve(model);
      }
      await vi.waitFor(() => expect(run.timers.length).toBeGreaterThan(0), { interval: 1 });
      if (archivedWhile === 'waiting') run.runtime.processPayload(archive, '/repo');
      await run.fire();
      expect(run.requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });
    }
  });

  it('stops the attempt an archive overtakes and keeps the timer a reconnect sets meanwhile, so a lead restored before it fires still sleeps', async () => {
    const model = { id: 'm', providerID: 'p', cacheLifetimeMs: 60_000, window: 1_000_000 };
    const mark = held();
    const reconnectModel = held();
    const live = {};
    let modelReads = 0;
    const run = setup({ live, model: () => ((modelReads += 1) === 3 ? reconnectModel.hold() : model) });
    run.quiet.mark.mockImplementationOnce(mark.hold);
    await run.idle();
    const attempt = run.fire();
    await mark.reached.promise;
    void run.runtime.resumeSleep();
    await reconnectModel.reached.promise;
    live.archived = 95_000;
    run.runtime.processPayload({ type: 'session.archived', properties: { sessionID: 'ses_lead' } }, '/repo');
    live.archived = undefined;
    reconnectModel.read.resolve(model);
    await vi.waitFor(() => expect(run.timers).toHaveLength(2), { interval: 1 });
    mark.read.resolve();
    await attempt;
    expect(run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    expect(run.quiet.unmark).toHaveBeenCalledWith('ses_lead');

    await run.fire();
    expect(run.requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });
  });

  it('puts the last checks and the compaction request in the lead\'s archive queue, so dropping a legacy restore entry lands before the checks or after the request', async () => {
    const pushing = Promise.withResolvers();
    const before = await withArchiveService({ ses_lead: null }, { archived: 50_000 }, pushing.promise);
    const run = setup(before.options);
    await run.idle();
    const archiving = before.archive.archive(['ses_lead'], 95_000);
    const attempt = run.fire();
    await Promise.race([before.queued, attempt]);
    pushing.resolve();
    await Promise.all([archiving, attempt]);
    expect(run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    expect(run.quiet.unmark).toHaveBeenCalledTimes(run.quiet.mark.mock.calls.length);

    const during = await withArchiveService({ ses_lead: null }, { archived: 50_000 });
    const trust = held();
    const guarded = setup({
      ...during.options,
      wrapFetch: guardedBy(trustHoldsPosts(trust), (upstream) => async (url, init) => {
        if (init?.method === 'POST') during.order.push('compact');
        return upstream(url, init);
      }),
    });
    await guarded.idle();
    const compacting = guarded.fire();
    await trust.reached.promise;
    const archivingLater = during.archive.archive(['ses_lead'], 95_000);
    await Promise.race([during.queued, during.archive.runForSession('ses_lead', async () => {})]);
    expect(await during.store.entry('ses_lead')).toBeNull();
    trust.read.resolve();
    await Promise.all([compacting, archivingLater]);
    expect(during.order).toEqual(['compact', 'archive']);
    expect(await during.store.entry('ses_lead')).toBeUndefined();
  });

  it('decides on the archive the startup migration moves from the legacy file to OpenCode as one state, and compacts nothing', async () => {
    const migrating = await withArchiveService({ ses_lead: 90_000 }, {});
    const record = held();
    const run = setup({ ...migrating.options, onRecord: record.hold });
    await run.idle();
    const attempt = run.fire();
    await record.reached.promise;
    const migration = migrating.archive.migrateLegacy();
    await Promise.race([migrating.queued, migration]);
    record.read.resolve();
    await Promise.all([attempt, migration]);
    expect(migrating.order).toEqual(['archive']);
    expect(run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    expect(run.quiet.unmark).toHaveBeenCalledTimes(run.quiet.mark.mock.calls.length);
  });

  it('gives up on a compaction request folder trust holds past its deadline: nothing goes out, Archive goes ahead, and no mark or note is left', async () => {
    const service = await withArchiveService({}, {});
    const trust = held();
    const postReached = Promise.withResolvers();
    const deadlines = [];
    const { run, quietCompaction } = withQuiet({
      ...service.options,
      deadline: () => deadlines[deadlines.push(new AbortController()) - 1].signal,
      wrapFetch: guardedBy(trustHoldsPosts(trust), (upstream) => (url, init) => {
        if (init?.method === 'POST') postReached.resolve();
        return upstream(url, init);
      }),
    });
    await run.idle();
    const attempt = run.fire();
    await trust.reached.promise;
    const archiving = service.archive.archive(['ses_lead'], 95_000);
    deadlines.at(-1).abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
    await Promise.all([attempt, archiving]);
    trust.read.resolve();
    await postReached.promise;
    expect(service.order).toEqual(['archive']);
    expect(run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    expect(quietCompaction.isQuiet('ses_lead')).toBe(false);
    expect(await run.runtime.sleepSummary('ses_lead', '/repo')).toBeNull();
  });

  it('keeps the note and the quiet mark when OpenCode does not acknowledge a sent compaction request in time, lets Archive go ahead, and gives the note only to that compaction', async () => {
    for (const admits of [true, false]) {
      const service = await withArchiveService({}, {});
      const answer = held();
      const deadlines = [];
      const { run, quietCompaction } = withQuiet({
        ...service.options,
        deadline: () => deadlines[deadlines.push(new AbortController()) - 1].signal,
        wrapFetch: guardedBy(async () => null, (upstream) => async (url, init) => {
          if (init?.method !== 'POST') return upstream(url, init);
          const admitted = admits ? await upstream(url, init) : null;
          const aborted = new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true }));
          await Promise.race([answer.hold(), aborted]);
          return admitted;
        }),
      });
      await run.idle();
      const attempt = run.fire();
      await answer.reached.promise;
      const archiving = service.archive.archive(['ses_lead'], 95_000);
      deadlines.at(-1).abort(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
      await Promise.all([attempt, archiving]);
      expect(service.order).toEqual(['archive']);
      expect(quietCompaction.isQuiet('ses_lead')).toBe(true);
      if (admits) {
        expect(await run.runtime.sleepSummary('ses_lead', '/repo')).toContain('session.messages for sessionId ses_lead');
      } else {
        service.options.live.running = 'msg_manual';
        expect(await run.runtime.sleepSummary('ses_lead', '/repo')).toBeNull();
      }
    }
  });

  it('stops a compaction request still waiting on folder trust when the lead is archived, so none goes out, and clears the note and the mark', async () => {
    const trust = held();
    const postReached = Promise.withResolvers();
    const { run, quietCompaction } = withQuiet({
      deadline: () => new AbortController().signal,
      wrapFetch: guardedBy(trustHoldsPosts(trust), (upstream) => (url, init) => {
        if (init?.method === 'POST') postReached.resolve();
        return upstream(url, init);
      }),
    });
    await run.idle();
    const attempt = run.fire();
    await trust.reached.promise;
    run.runtime.processPayload({ type: 'session.archived', properties: { sessionID: 'ses_lead' } }, '/repo');
    trust.read.resolve();
    await Promise.all([attempt, postReached.promise]);
    expect(run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    expect(quietCompaction.isQuiet('ses_lead')).toBe(false);
    expect(await run.runtime.sleepSummary('ses_lead', '/repo')).toBeNull();
  });

  it('stops every attempt still waiting on folder trust when the lead is archived, also one a reconnect replaced', async () => {
    const trust = held();
    const posted = [Promise.withResolvers(), Promise.withResolvers()];
    let posts = 0;
    const run = setup({
      deadline: () => new AbortController().signal,
      wrapFetch: guardedBy(async ({ method }) => {
        if (method !== 'POST') return null;
        posted[posts++]?.resolve();
        await trust.read.promise;
        return null;
      }),
    });
    await run.idle();
    const first = run.fire();
    await posted[0].promise;
    void run.runtime.resumeSleep();
    await vi.waitFor(() => expect(run.timers).toHaveLength(2), { interval: 1 });
    const second = run.fire();
    await posted[1].promise;
    run.runtime.processPayload({ type: 'session.archived', properties: { sessionID: 'ses_lead' } }, '/repo');
    trust.read.resolve();
    await Promise.all([first, second]);
    expect(run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
  });

  it('marks the compaction quiet once the archive queue lets the attempt in, so a restore that outlasts a mark keeps it quiet, and a skipped attempt leaves none', async () => {
    const quietRun = async (live, change) => {
      const pushing = Promise.withResolvers();
      const service = await withArchiveService({}, live, pushing.promise);
      const { run, quietCompaction } = withQuiet(service.options);
      await run.idle();
      const changing = change(service.archive);
      const attempt = run.fire();
      await Promise.race([service.queued, attempt]);
      run.tick(31_000);
      pushing.resolve();
      await Promise.all([changing, attempt]);
      return { run, quietCompaction };
    };

    const restored = await quietRun({ archived: 50_000 }, (archive) => archive.unarchive(['ses_lead']));
    expect(restored.run.requests).toContainEqual({ route: '/api/session/ses_lead/compact', method: 'POST' });
    expect(restored.quietCompaction.admit({ type: 'session.execution.started', data: { sessionID: 'ses_lead' } })).toEqual([]);

    const archived = await quietRun({}, (archive) => archive.archive(['ses_lead'], 95_000));
    expect(archived.run.requests.some((request) => request.route.endsWith('/compact'))).toBe(false);
    expect(archived.quietCompaction.isQuiet('ses_lead')).toBe(false);
  });

  it("removes a deleted lead's brief", () => {
    const { runtime, briefs } = setup();
    runtime.processPayload({ type: 'session.deleted', properties: { sessionID: 'ses_lead' } }, '');
    expect(briefs.remove).toHaveBeenCalledWith('ses_lead');
  });
});

describe('workflow runs without approval', () => {
  const decide = async (settings, metadata) => {
    const { createSessionLeadServer } = await import('./server.js');
    const server = createSessionLeadServer({
      dataDir: await dataDir(),
      readSessionMetadata: async () => metadata,
      updateMetadata: async () => ({ changed: false }),
      resolveSessionDirectory: async () => '/repo',
      syncBriefEntry: async () => true,
      executeControl: async () => ({ sessions: [] }),
      readWorkflowSettings: async () => settings,
      createError,
      buildOpenCodeUrl: (route) => route,
      getOpenCodeAuthHeaders: () => ({}),
      registerResult: async () => ({}),
    });
    return server.startsWorkflowWithoutApproval('ses_x');
  };

  it('start at once for every session, for leads only, or never', async () => {
    expect(await decide({ agentWorkflowAutoApprove: true }, {})).toBe(true);
    expect(await decide({ agentWorkflowAutoApproveLeads: true }, LEAD)).toBe(true);
    expect(await decide({ agentWorkflowAutoApproveLeads: true }, {})).toBe(false);
    expect(await decide({}, LEAD)).toBe(false);
    expect(await decide(null, LEAD)).toBe(false);
  });
});

describe('brief entry', () => {
  it('keeps the brief the conversation began with until a compaction brings it up to date', async () => {
    const briefs = createLeadBriefStore({ dataDir: await dataDir() });
    const puts = [];
    const entry = createLeadBriefEntry({ briefs, putEntry: async (...args) => { puts.push(args); return true; } });
    expect(await entry.forEntry('ses_lead')).toBeNull();
    await briefs.write('ses_lead', '# Goal\n');
    expect(await entry.forEntry('ses_lead')).toBeNull();
    await entry.refresh('ses_lead', '/repo', true);
    expect(await entry.forEntry('ses_lead')).toBe('# Goal\n');
    await briefs.write('ses_lead', '# Goal, edited\n');
    expect(await entry.forEntry('ses_lead')).toBe('# Goal\n');
    await entry.refresh('ses_lead', '/repo', true);
    expect(puts).toEqual([['ses_lead', '/repo', '# Goal\n'], ['ses_lead', '/repo', '# Goal, edited\n']]);
    expect(await entry.forEntry('ses_lead')).toBe('# Goal, edited\n');
    await briefs.write('ses_lead', '# Third\n');
    await entry.refresh('ses_lead', '/repo', false);
    expect(await entry.forEntry('ses_lead')).toBe('# Third\n');
  });
});

describe('handing a session to a lead', () => {
  const setup = ({ sessions = {}, busy = false, failMetadata = false, failWake = false, revert = undefined } = {}) => {
    const metadata = { ses_lead: LEAD, ses_old: {}, ...sessions };
    const calls = [];
    const client = {
      session: {
        get: async ({ sessionID }) => ({ id: sessionID, title: 'Old work', revert: sessionID === 'ses_lead' ? revert : undefined, permissions: [{ action: 'edit', resource: '*', effect: 'allow' }] }),
        update: async (input) => { calls.push(['update', input.sessionID, input.permissions.map((rule) => rule.action)]); },
        synthetic: async (input) => {
          if (failWake && input.resume) throw new Error('lead unreachable');
          calls.push(['synthetic', input.sessionID, input.resume === true, input.text]);
        },
      },
      message: { list: async () => ({ data: [{ id: 'msg_turn', type: 'assistant' }, { id: 'msg_idle', type: 'idle' }] }) },
    };
    const handover = createLeadHandover({
      resolveSessionDirectory: async () => '/repo',
      readSessionMetadata: async (id) => metadata[id],
      updateMetadata: async (id, decide) => {
        if (failMetadata) throw new Error('disk full');
        const patch = decide(metadata[id]);
        if (patch) metadata[id] = patch;
        return { changed: patch !== null };
      },
      openCode: () => client,
      isBusy: async () => busy,
      registerResult: async (entry) => { calls.push(['register', entry.parentSessionId, entry.sessionId, entry.afterIdleId]); },
      createError,
      now: () => 7,
    });
    return { handover, calls, metadata };
  };

  it('makes the session one of the lead\'s own and wakes the lead with it', async () => {
    const { handover, calls, metadata } = setup({ busy: true });
    await handover.handOver('ses_old', 'ses_lead');
    expect(metadata.ses_old).toEqual({ openchamber: { kind: 'operator-child', parentID: 'ses_lead' } });
    expect(calls[0]).toEqual(['update', 'ses_old', ['edit', 'question', 'openchamber_secret', 'openchamber_report']]);
    expect(calls).toContainEqual(['register', 'ses_lead', 'ses_old', 'msg_idle']);
    const wake = calls.find(([kind, id]) => kind === 'synthetic' && id === 'ses_lead');
    expect(wake[2]).toBe(true);
    expect(wake[3]).toContain('"Old work" (ses_old)');
    expect(wake[3]).toContain('Its answer comes to you');
  });

  it('starts following an idle session too, so every later answer of it reaches the lead', async () => {
    const { handover, calls } = setup({ busy: false });
    await handover.handOver('ses_old', 'ses_lead');
    expect(calls).toContainEqual(['register', 'ses_lead', 'ses_old', 'msg_idle']);
  });

  it('refuses a lead, a session another one runs and the lead itself, and undoes the permissions when the link fails', async () => {
    const refused = setup({ sessions: { ses_other_lead: LEAD, ses_theirs: { openchamber: { kind: 'operator-child', parentID: 'ses_x' } }, ses_hubs: { openchamber: { kind: 'operator-child', remoteOwner: { hub: 'hub-server-id-0123456789', hubLabel: 'Laptop', sessionId: 'ses_hubparent' } } } } });
    for (const sessionId of ['ses_other_lead', 'ses_theirs', 'ses_hubs', 'ses_lead']) {
      await expect(refused.handover.handOver(sessionId, 'ses_lead')).rejects.toHaveProperty('status');
    }
    await expect(refused.handover.handOver('ses_old', 'ses_old')).rejects.toMatchObject({ status: 400 });
    expect(refused.calls).toEqual([]);

    const failing = setup({ failMetadata: true });
    await expect(failing.handover.handOver('ses_old', 'ses_lead')).rejects.toThrow('disk full');
    expect(failing.calls.at(-1)).toEqual(['update', 'ses_old', ['edit']]);
    expect(failing.calls.some(([kind]) => kind === 'synthetic')).toBe(false);
  });

  it('gives the session back when the lead cannot be woken, and refuses a lead with an undo waiting', async () => {
    const unreachable = setup({ failWake: true, busy: true });
    await expect(unreachable.handover.handOver('ses_old', 'ses_lead')).rejects.toThrow('lead unreachable');
    expect(unreachable.metadata.ses_old).toEqual({ openchamber: { kind: null, parentID: null, report: null } });
    expect(unreachable.calls.at(-1)).toEqual(['update', 'ses_old', ['edit']]);
    expect(unreachable.calls.some(([kind]) => kind === 'register')).toBe(false);

    const reverting = setup({ revert: { messageID: 'msg_1' } });
    await expect(reverting.handover.handOver('ses_old', 'ses_lead')).rejects.toMatchObject({ status: 409 });
    expect(reverting.calls).toEqual([]);
  });

  it('hands one session to one lead when two ask at once', async () => {
    const { handover, calls, metadata } = setup({ sessions: { ses_lead2: LEAD } });
    const results = await Promise.allSettled([handover.handOver('ses_old', 'ses_lead'), handover.handOver('ses_old', 'ses_lead2')]);
    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'rejected']);
    expect(metadata.ses_old.openchamber.parentID).toBe('ses_lead');
    expect(calls.filter(([kind]) => kind === 'update')).toEqual([['update', 'ses_old', ['edit', 'question', 'openchamber_secret', 'openchamber_report']]]);
  });
});
