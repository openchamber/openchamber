import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createOpenCodeSkillListReader } from './skill-list-read.js';

const builtIn = { id: 'report', name: 'Report', path: '<built-in>', scope: 'user', source: 'opencode', description: 'Built in', content: '# Report' };
const onDisk = { name: 'disk-skill', path: '/home/.agents/skills/disk-skill/SKILL.md', scope: 'user', source: 'agents', description: 'On disk' };
const remembered = { ...builtIn, content: '' };
const never = () => new Promise(() => {});

describe('OpenCode skill list read', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('waits for the very first answer, however long it takes', async () => {
    vi.useFakeTimers();
    const readList = createOpenCodeSkillListReader(1_000);
    let answer;
    const pending = readList('project:/a', () => new Promise((resolve) => { answer = resolve; }), [onDisk]);
    await vi.advanceTimersByTimeAsync(60_000);
    answer([builtIn, onDisk]);
    expect(await pending).toEqual({ skills: [builtIn, onDisk], current: true, answered: true });
  });

  it('answers a late read with what that scope listed beyond the disk scan, without bodies', async () => {
    vi.useFakeTimers();
    const readList = createOpenCodeSkillListReader(1_000);
    await readList('project:/a', async () => [builtIn, { ...onDisk, modelSkillId: 'disk' }], [onDisk]);

    const pending = readList('project:/a', never, [onDisk]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toEqual({ skills: [remembered], modelSkillIds: ['disk'], current: true, answered: false });
  });

  it('counts what a scope listed as the current list for a minute after OpenCode answered', async () => {
    vi.useFakeTimers();
    const readList = createOpenCodeSkillListReader(1_000);
    await readList('project:/a', async () => [builtIn], []);

    await vi.advanceTimersByTimeAsync(58_000);
    const recent = readList('project:/a', never, []);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await recent).current).toBe(true);

    await vi.advanceTimersByTimeAsync(2_000);
    const old = readList('project:/a', never, []);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await old).toEqual({ skills: [remembered], modelSkillIds: [], current: false, answered: false });
  });

  it('uses an answer that arrives inside the wait', async () => {
    vi.useFakeTimers();
    const readList = createOpenCodeSkillListReader(1_000);
    await readList('project:/a', async () => [builtIn], []);

    let answer;
    const pending = readList('project:/a', () => new Promise((resolve) => { answer = resolve; }), []);
    await vi.advanceTimersByTimeAsync(900);
    answer([onDisk]);
    expect(await pending).toEqual({ skills: [onDisk], current: true, answered: true });
  });

  it('keeps what a scope listed when OpenCode fails, and reports nothing known as unanswered', async () => {
    const readList = createOpenCodeSkillListReader(1_000);
    expect(await readList('project:/a', async () => null, [])).toEqual({ skills: [], current: false, answered: false });

    await readList('project:/a', async () => [builtIn], []);
    expect(await readList('project:/a', async () => null, [])).toEqual({ skills: [remembered], modelSkillIds: [], current: false, answered: false });
  });

  it('starts a scope never read before from the user-level skills of the latest answer', async () => {
    vi.useFakeTimers();
    const readList = createOpenCodeSkillListReader(1_000);
    const mcp = { ...remembered, id: 'docs:guide', name: 'docs:guide' };
    const projectOnly = { name: 'configured', path: '<built-in>', scope: 'project', source: 'opencode', description: '' };
    await readList('project:/a', async () => [builtIn, mcp, projectOnly], []);

    const pending = readList('project:/new-chat', never, []);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await pending).toEqual({ skills: [remembered], current: false, answered: false });
    expect((await readList('project:/a', async () => null, [])).skills.map((skill) => skill.name)).toEqual(['Report', 'docs:guide', 'configured']);
  });

  it('keeps a file skill only OpenCode lists while its file exists', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-skill-list-read-'));
    try {
      const file = path.join(root, 'SKILL.md');
      fs.writeFileSync(file, '---\nname: managed\n---\n');
      const managed = { name: 'managed', path: file, scope: 'user', source: 'opencode', description: '' };
      const readList = createOpenCodeSkillListReader(1_000);
      await readList('project:/a', async () => [managed], []);
      expect((await readList('project:/a', async () => null, [])).skills.map((skill) => skill.name)).toEqual(['managed']);

      fs.rmSync(file);
      expect((await readList('project:/a', async () => null, [])).skills).toEqual([]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('remembers what a late answer listed for the next read', async () => {
    vi.useFakeTimers();
    const readList = createOpenCodeSkillListReader(1_000);
    await readList('project:/a', async () => [builtIn], []);

    const added = { ...remembered, id: 'docs:guide', name: 'docs:guide' };
    let answer;
    const late = readList('project:/a', () => new Promise((resolve) => { answer = resolve; }), []);
    await vi.advanceTimersByTimeAsync(1_000);
    expect((await late).skills).toEqual([remembered]);
    answer([builtIn, added]);
    await vi.advanceTimersByTimeAsync(0);

    const next = readList('project:/a', never, []);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(await next).toEqual({ skills: [remembered, added], modelSkillIds: [], current: true, answered: false });
  });
});
