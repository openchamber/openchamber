import './opencodeConfigTestHome';
import { describe, expect, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { skillDeletionTarget } from '../../ui/src/components/sections/skills/skillLocations';
import { skillRequest } from '../webview/skillRequest';
import { deleteBridgeSkill } from './bridge-skill-deletion';

import {
  createSkill,
  deleteSkill,
  discoverSkills,
  getSkillSources,
  updateSkill,
} from './opencodeConfig';
import { BUILT_IN_SKILL_LOCATION, mergeDiscoveredSkills } from './discovered-skills';
import {
  deleteSkillSupportingFile,
  readSkillSupportingFile,
  writeSkillSupportingFile,
} from './skill-supporting-files';

describe('VS Code skill discovery parity', () => {
  test('deleting a home skill cannot remove the config copy, even on retry', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skill-home-'));
    const homedir = spyOn(os, 'homedir').mockReturnValue(home);
    const name = path.basename(home);
    const selected = path.join(home, '.opencode', 'skills', name);
    const config = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', name);
    try {
      for (const folder of [selected, config]) {
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: ${name}\n---\n`);
      }
      const remove = (folder) => {
        const skill = { name, path: path.join(folder, 'SKILL.md'), scope: 'user', source: 'opencode' };
        const { location } = skillDeletionTarget(skill, null);
        const url = new URL(`https://localhost/api/config/skills/${name}?${new URLSearchParams(location)}`);
        return deleteBridgeSkill(skillRequest(url, 'DELETE'));
      };
      expect(remove(selected).success).toBe(true);
      expect(fs.existsSync(selected)).toBe(false);
      expect(() => remove(selected)).toThrow();
      expect(fs.existsSync(config)).toBe(true);
      expect(remove(config).success).toBe(true);
      expect(fs.existsSync(config)).toBe(false);
    } finally {
      homedir.mockRestore();
      fs.rmSync(home, { recursive: true, force: true });
      fs.rmSync(config, { recursive: true, force: true });
    }
  });

  test('deletes only the selected project source and refuses invalid folder names', () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-skill-delete-'));
    const name = path.basename(project);
    const user = path.join(process.env.XDG_CONFIG_HOME, 'opencode', 'skills', name);
    const selected = path.join(project, '.opencode', 'skills', name);
    const other = path.join(project, '.agents', 'skills', name);
    const location = { scope: 'project', source: 'opencode' };
    try {
      for (const folder of [user, selected, other]) {
        fs.mkdirSync(folder, { recursive: true });
        fs.writeFileSync(path.join(folder, 'SKILL.md'), `---\nname: ${name}\n---\n`);
      }
      for (const invalid of ['', '.', '..', 'a/b', 'a\\b', '  ', 'a:b']) {
        expect(() => deleteSkill(invalid, project, location)).toThrow('Invalid skill folder name');
      }
      deleteSkill(name, project, location);
      expect(fs.existsSync(selected)).toBe(false);
      expect(fs.existsSync(other)).toBe(true);
      expect(fs.existsSync(user)).toBe(true);
      expect(() => deleteSkill(name, project, location)).toThrow();
      expect(fs.existsSync(user)).toBe(true);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
      fs.rmSync(user, { recursive: true, force: true });
    }
  });

  test('refuses linked skill roots and linked skill directories', () => {
    const project = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-skill-links-'));
    const root = path.join(project, '.agents', 'skills');
    const outside = path.join(project, 'other');
    const skill = path.join(outside, 'one');
    const remove = () => deleteSkill('one', project, { scope: 'project', source: 'agents' });
    try {
      fs.mkdirSync(skill, { recursive: true });
      fs.writeFileSync(path.join(skill, 'SKILL.md'), '---\nname: one\n---\n');
      fs.mkdirSync(path.dirname(root));
      fs.symlinkSync(outside, root, 'junction');
      expect(remove).toThrow('Invalid skill directory');
      fs.unlinkSync(root);
      fs.mkdirSync(root);
      fs.symlinkSync(skill, path.join(root, 'one'), 'junction');
      expect(remove).toThrow('Invalid skill directory');
      expect(fs.existsSync(skill)).toBe(true);
    } finally {
      fs.rmSync(project, { recursive: true, force: true });
    }
  });

  test('lists one skill per directory and skips hidden, dependency and nested ones', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-skill-scan-')));
    const write = (relative, name) => {
      const file = path.join(root, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `---\nname: ${name}\ndescription: ${name} skill\n---\nBody\n`, 'utf8');
    };
    try {
      fs.mkdirSync(path.join(root, '.git'), { recursive: true });
      write('.agents/skills/parent/SKILL.md', 'parent');
      // Inside a skill: OpenCode does not look there for more skills.
      write('.agents/skills/parent/bundled/inner/SKILL.md', 'inner-skill');
      write('.agents/skills/group/node_modules/dep/skills/dep-skill/SKILL.md', 'dep-skill');
      write('.agents/skills/.hidden/hidden-skill/SKILL.md', 'hidden-skill');
      write('.agents/skills/group/child/SKILL.md', 'child');

      const names = discoverSkills(root)
        .filter((skill) => skill.path.startsWith(root))
        .map((skill) => skill.name)
        .sort();

      expect(names).toEqual(['child', 'parent']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // A file link needs elevation on Windows.
  test.skipIf(process.platform === 'win32')('treats a linked SKILL.md as the skill and does not search below it', () => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-linked-skill-')));
    const write = (relative, name) => {
      const file = path.join(root, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `---\nname: ${name}\ndescription: ${name} skill\n---\nBody\n`, 'utf8');
    };
    try {
      fs.mkdirSync(path.join(root, '.git'), { recursive: true });
      write('shared/parent.md', 'parent');
      fs.mkdirSync(path.join(root, '.agents/skills/parent'), { recursive: true });
      fs.symlinkSync(path.join(root, 'shared/parent.md'), path.join(root, '.agents/skills/parent/SKILL.md'));
      write('.agents/skills/parent/bundled/child/SKILL.md', 'nested-child');
      // A grouping folder whose SKILL.md link is dangling still hands down its children.
      fs.mkdirSync(path.join(root, '.agents/skills/group'), { recursive: true });
      fs.symlinkSync(path.join(root, 'missing.md'), path.join(root, '.agents/skills/group/SKILL.md'));
      write('.agents/skills/group/beta/SKILL.md', 'beta');

      const found = discoverSkills(root)
        .filter((skill) => skill.path.startsWith(root))
        .map((skill) => [skill.name, path.relative(root, skill.path).split(path.sep).join('/')])
        .sort((a, b) => a[0].localeCompare(b[0]));

      expect(found).toEqual([
        ['beta', '.agents/skills/group/beta/SKILL.md'],
        ['parent', '.agents/skills/parent/SKILL.md'],
      ]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('merges OpenCode API skills with locally discovered fallback skills', () => {
    const merged = mergeDiscoveredSkills(
      [
        { name: 'built-in', path: BUILT_IN_SKILL_LOCATION, scope: 'user', source: 'opencode' },
        { name: 'local-first', path: '/tmp/local-first/SKILL.md', scope: 'user', source: 'agents' },
      ],
      [
        { name: 'local-first', path: '/tmp/local-first/SKILL.md', scope: 'user', source: 'agents' },
        { name: 'local-only', path: '/tmp/local-only/SKILL.md', scope: 'project', source: 'claude' },
      ],
    );

    expect(merged.map((skill) => skill.name)).toEqual(['built-in', 'local-first', 'local-only']);
  });

  test('resolves built-in skills without treating the virtual location as a file', () => {
    const discoveredSkill = {
      name: 'customize-opencode',
      path: BUILT_IN_SKILL_LOCATION,
      scope: 'user',
      source: 'opencode',
      description: 'Customize opencode',
      content: '# Customize opencode\n\nUse for config work.',
    };

    const sources = getSkillSources('customize-opencode', '/tmp/openchamber-vscode-skills-test', discoveredSkill);

    expect(sources.md.exists).toBe(true);
    expect(sources.md.path).toBeNull();
    expect(sources.md.dir).toBeNull();
    expect(sources.md.scope).toBe('user');
    expect(sources.md.source).toBe('opencode');
    expect(sources.md.description).toBe('Customize opencode');
    expect(sources.md.instructions).toBe('# Customize opencode\n\nUse for config work.');
    expect(sources.md.fields).toEqual(['description', 'instructions']);
  });
});

describe('VS Code skill supporting files', () => {
  const withSkillDir = (run) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-skill-files-')));
    const skillDir = path.join(root, 'skill');
    fs.mkdirSync(skillDir, { recursive: true });
    fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '---\nname: demo\ndescription: demo skill\n---\nBody\n', 'utf8');
    try {
      run({ root, skillDir });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };

  test('reads, writes and deletes a nested supporting file', () => {
    withSkillDir(({ skillDir }) => {
      writeSkillSupportingFile(skillDir, 'notes/example.txt', 'hello');
      expect(readSkillSupportingFile(skillDir, 'notes/example.txt')).toBe('hello');

      deleteSkillSupportingFile(skillDir, 'notes/example.txt');
      expect(readSkillSupportingFile(skillDir, 'notes/example.txt')).toBeNull();
      expect(fs.existsSync(path.join(skillDir, 'notes'))).toBe(false);
      expect(fs.existsSync(skillDir)).toBe(true);
    });
  });

  test('keeps names that only start with two dots inside the skill directory', () => {
    withSkillDir(({ skillDir }) => {
      writeSkillSupportingFile(skillDir, '..notes.md', 'dots');
      expect(fs.readFileSync(path.join(skillDir, '..notes.md'), 'utf8')).toBe('dots');
      expect(readSkillSupportingFile(skillDir, '..notes.md')).toBe('dots');
      deleteSkillSupportingFile(skillDir, '..notes.md');
      expect(fs.existsSync(path.join(skillDir, '..notes.md'))).toBe(false);
    });
  });

  test('refuses a write or read that leaves the skill directory', () => {
    withSkillDir(({ root, skillDir }) => {
      expect(() => writeSkillSupportingFile(skillDir, '../escape.txt', 'x')).toThrow();
      expect(fs.existsSync(path.join(root, 'escape.txt'))).toBe(false);

      fs.writeFileSync(path.join(root, 'secret.txt'), 'secret', 'utf8');
      expect(() => readSkillSupportingFile(skillDir, '../secret.txt')).toThrow();
      expect(() => readSkillSupportingFile(skillDir, path.join(root, 'secret.txt'))).toThrow();
    });
  });

  test('refuses a delete that leaves the skill directory', () => {
    withSkillDir(({ root, skillDir }) => {
      const victim = path.join(root, 'victim.txt');
      fs.writeFileSync(victim, 'keep', 'utf8');

      expect(() => deleteSkillSupportingFile(skillDir, '../victim.txt')).toThrow();
      expect(fs.readFileSync(victim, 'utf8')).toBe('keep');
    });
  });

  // A file link needs elevation on Windows.
  test.skipIf(process.platform === 'win32')('refuses paths that leave the skill directory through a symlink', () => {
    withSkillDir(({ root, skillDir }) => {
      const outside = path.join(root, 'outside');
      fs.mkdirSync(outside);
      fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret', 'utf8');
      fs.symlinkSync(outside, path.join(skillDir, 'linked-dir'), 'dir');
      fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(skillDir, 'linked-file.txt'));
      fs.symlinkSync(path.join(outside, 'missing.txt'), path.join(skillDir, 'dangling.txt'));

      expect(() => readSkillSupportingFile(skillDir, 'linked-dir/secret.txt')).toThrow();
      expect(() => readSkillSupportingFile(skillDir, 'linked-file.txt')).toThrow();
      expect(() => writeSkillSupportingFile(skillDir, 'linked-file.txt', 'overwritten')).toThrow();
      expect(() => writeSkillSupportingFile(skillDir, 'linked-dir/new/escape.txt', 'x')).toThrow();
      expect(() => writeSkillSupportingFile(skillDir, 'dangling.txt', 'x')).toThrow();
      expect(() => deleteSkillSupportingFile(skillDir, 'linked-dir/secret.txt')).toThrow();

      expect(fs.readFileSync(path.join(outside, 'secret.txt'), 'utf8')).toBe('secret');
      expect(fs.readdirSync(outside).sort()).toEqual(['secret.txt']);
    });
  });
});

describe('VS Code skill supporting files in create and update', () => {
  const withProject = (run) => {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-skill-batch-')));
    try {
      run({ root });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };

  test('a create with an escaping supporting file leaves no skill behind', () => {
    withProject(({ root }) => {
      expect(() => createSkill('escape-create', {
        description: 'demo',
        instructions: 'Body',
        supportingFiles: [
          { path: 'ok.txt', content: 'ok' },
          { path: '../../escape.txt', content: 'x' },
        ],
      }, root, 'project')).toThrow();

      expect(fs.existsSync(path.join(root, '.opencode', 'skills', 'escape-create'))).toBe(false);
      expect(fs.existsSync(path.join(root, '.opencode', 'escape.txt'))).toBe(false);
    });
  });

  test('a create whose supporting files collide leaves no skill behind', () => {
    withProject(({ root }) => {
      expect(() => createSkill('collide-create', {
        description: 'demo',
        instructions: 'Body',
        supportingFiles: [
          { path: 'notes', content: 'file' },
          { path: 'notes/example.txt', content: 'nested' },
        ],
      }, root, 'project')).toThrow();

      expect(fs.existsSync(path.join(root, '.opencode', 'skills', 'collide-create'))).toBe(false);
    });
  });

  test('an update with an escaping supporting file changes nothing', () => {
    withProject(({ root }) => {
      createSkill('escape-update', {
        description: 'before',
        instructions: 'Body',
        supportingFiles: [{ path: 'keep.txt', content: 'keep' }],
      }, root, 'project');
      const skillDir = path.join(root, '.opencode', 'skills', 'escape-update');
      const skillMd = fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8');

      expect(() => updateSkill('escape-update', {
        description: 'after',
        supportingFiles: [
          { path: 'keep.txt', delete: true },
          { path: 'new.txt', content: 'new' },
          { path: '../outside.txt', content: 'x' },
        ],
      }, root)).toThrow();

      expect(fs.readFileSync(path.join(skillDir, 'SKILL.md'), 'utf8')).toBe(skillMd);
      expect(fs.readFileSync(path.join(skillDir, 'keep.txt'), 'utf8')).toBe('keep');
      expect(fs.existsSync(path.join(skillDir, 'new.txt'))).toBe(false);
      expect(fs.existsSync(path.join(root, '.opencode', 'skills', 'outside.txt'))).toBe(false);
    });
  });
});
