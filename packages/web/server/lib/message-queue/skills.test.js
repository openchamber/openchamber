import { describe, expect, it, vi } from 'vitest';
import { createQueuedSkills } from './skills.js';

const SESSION = 'ses_queue_skills_1';
const DIRECTORY = '/repo';

const ACTIVE_PLUGIN = [{ source: { type: 'builtin' }, features: {}, state: { status: 'active' } }];

/**
 * A fake OpenCode: the skill list `/api/skill` answers, and a log of every
 * prompt or synthetic message the queue sent. `rejectPromptSkills` makes the
 * first prompt fail the way OpenCode rejects an id it does not know.
 */
const createOpenCode = ({ skills = [], rejectPromptSkills = false } = {}) => {
  const sent = [];
  let rejected = false;
  const openCodeFetch = async (fetchPath, options = {}) => {
    if (fetchPath === '/api/plugin') return ACTIVE_PLUGIN;
    if (fetchPath === '/api/skill') return skills;
    sent.push({ path: fetchPath, method: options.method, body: options.body });
    if (rejectPromptSkills && fetchPath.endsWith('/prompt') && !rejected) {
      rejected = true;
      throw { status: 400, message: 'Skill not found: any' };
    }
    return {};
  };
  return { sent, openCodeFetch };
};

const prepareSkills = async ({ skills, names, rejectPromptSkills = false }) => {
  const openCode = createOpenCode({ skills, rejectPromptSkills });
  const persist = vi.fn(async () => {});
  const queued = createQueuedSkills({ openCodeFetch: openCode.openCodeFetch, persist, now: () => 1000 });
  const prepared = await queued.prepare(SESSION, DIRECTORY, { skills: names }, false, async () => {});
  return { openCode, persist, prepared };
};

describe('queued skill mentions', () => {
  it('attaches a skill mentioned in another case and sends its id', async () => {
    const { openCode, prepared } = await prepareSkills({
      skills: [{ id: 'vaninollc-AI', name: 'vaninollc-AI' }],
      names: ['vaninollc-ai'],
    });

    await prepared.admitUnresolved();
    await prepared.sendPrompt('use the skill', [], undefined);

    expect(openCode.sent).toEqual([
      { path: `/api/session/${SESSION}/prompt`, method: 'POST', body: { text: 'use the skill', skills: [{ id: 'vaninollc-AI' }] } },
    ]);
  });

  it('attaches a skill whose id matches without regard to case when the name does not', async () => {
    const { openCode, prepared } = await prepareSkills({
      skills: [{ id: 'Docs-Export', name: 'docs export' }],
      names: ['docs-export'],
    });

    await prepared.admitUnresolved();
    await prepared.sendPrompt('export the docs', [], undefined);

    expect(openCode.sent).toEqual([
      { path: `/api/session/${SESSION}/prompt`, method: 'POST', body: { text: 'export the docs', skills: [{ id: 'Docs-Export' }] } },
    ]);
  });

  it('names the registered skill when OpenCode rejects the attached id', async () => {
    const { openCode, prepared } = await prepareSkills({
      skills: [{ id: 'code-audit', name: 'audit' }],
      names: ['Audit'],
      rejectPromptSkills: true,
    });

    await prepared.sendPrompt('check it', [], undefined);

    expect(openCode.sent).toEqual([
      { path: `/api/session/${SESSION}/prompt`, method: 'POST', body: { text: 'check it', skills: [{ id: 'code-audit' }] } },
      {
        path: `/api/session/${SESSION}/synthetic`,
        method: 'POST',
        body: { id: expect.stringMatching(/^msg_/), text: expect.stringContaining('message: $audit.'), resume: false },
      },
      { path: `/api/session/${SESSION}/prompt`, method: 'POST', body: { text: 'check it' } },
    ]);
  });

  it('keeps a mention that matches no skill unresolved and logs it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const { openCode, prepared } = await prepareSkills({
        skills: [{ id: 'setup-skills', name: 'Setup Skills' }],
        names: ['ghost-skill'],
      });

      await prepared.admitUnresolved();
      await prepared.sendPrompt('go $ghost-skill', [], undefined);

      expect(warn).toHaveBeenCalledWith('[message-queue] skill mention did not resolve to a known skill:', 'ghost-skill');
      expect(openCode.sent.map((entry) => entry.path)).toEqual([
        `/api/session/${SESSION}/synthetic`,
        `/api/session/${SESSION}/prompt`,
      ]);
      expect(openCode.sent[0].body.text).toContain('message: $ghost-skill.');
      expect(openCode.sent[1].body).toEqual({ text: 'go $ghost-skill' });
    } finally {
      warn.mockRestore();
    }
  });

  it('prefers an exact match and refuses a case-only match between two skills', async () => {
    const skills = [{ id: 'deploy-upper', name: 'Deploy' }, { id: 'deploy-lower', name: 'deploy' }];

    const exact = await prepareSkills({ skills, names: ['deploy'] });
    await exact.prepared.sendPrompt('ship it', [], undefined);
    expect(exact.openCode.sent).toEqual([
      { path: `/api/session/${SESSION}/prompt`, method: 'POST', body: { text: 'ship it', skills: [{ id: 'deploy-lower' }] } },
    ]);

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const ambiguous = await prepareSkills({ skills, names: ['DEPLOY'] });
      await ambiguous.prepared.admitUnresolved();
      await ambiguous.prepared.sendPrompt('ship it', [], undefined);

      expect(warn).toHaveBeenCalledWith('[message-queue] skill mention did not resolve to a known skill:', 'DEPLOY');
      expect(ambiguous.openCode.sent.map((entry) => entry.path)).toEqual([
        `/api/session/${SESSION}/synthetic`,
        `/api/session/${SESSION}/prompt`,
      ]);
      expect(ambiguous.openCode.sent[1].body).toEqual({ text: 'ship it' });
    } finally {
      warn.mockRestore();
    }
  });
});
