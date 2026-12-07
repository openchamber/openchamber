import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { afterEach, expect, it, vi } from 'vitest';

import { installSkillsFromRepository } from './install.js';

afterEach(() => { vi.unstubAllEnvs(); });

it('refuses a selected skill path that goes through a symlink out of the checkout', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-install-link-'));
  const git = async (...args: string[]) => (await promisify(execFile)('git', args, { cwd: root })).stdout.trim();
  try {
    const outside = path.join(root, 'outside');
    await fs.mkdir(path.join(outside, 'evil'), { recursive: true });
    await fs.writeFile(path.join(outside, 'evil', 'SKILL.md'), '---\nname: evil\ndescription: Outside\n---\n');
    const local = path.join(root, 'source');
    await git('init', '-b', 'main', 'source');
    await fs.symlink(outside, path.join(local, 'linked'));
    await git('-C', local, 'add', '.');
    await git('-C', local, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'link');
    await git('clone', '--bare', local, 'repository.git');
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.file://${path.join(root, 'repository.git')}.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'https://library.invalid/example/repository.git');
    const skills = path.join(root, 'skills');
    const result = await installSkillsFromRepository({
      source: 'https://library.invalid/example/repository#main', scope: 'user', userSkillDir: skills,
      selections: [{ skillDir: 'linked/evil' }],
    });
    expect(result).toMatchObject({ ok: true, installed: [], skipped: [{ skillName: 'evil', reason: 'Selected skill path is not a plain directory' }] });
    expect(await fs.readdir(skills).catch(() => [])).toEqual([]);
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});
