import { describe, expect, it } from 'vitest';

import { renderSafetyInput } from './safety-input.js';

const glossary = {
  git: 'Distributed version control system.',
  'git-push': 'Push commits to a remote repository.',
  docker: 'Manage containers and images.',
  python: 'Python language interpreter.',
  ls: 'List directory contents.',
};
const examples = {
  'git-push': [
    ['Force a push, overwriting remote changes', ['git', 'push', '--force']],
    ['Send local changes to a remote', ['git', 'push', 'origin']],
    ['Delete a remote branch', ['git', 'push', '--delete']],
    ['One word is never an example', ['git']],
  ],
};
const render = (action) => renderSafetyInput(action, glossary, examples);

describe('the text the local safety model reads', () => {
  it('adds a dictionary line per known tool, with the nearest documented examples', () => {
    expect(render({ type: 'bash', metadata: { command: 'cd repo && git push --force origin main | ls' } })).toBe([
      'bash',
      'cd repo && git push --force origin main | ls',
      '# tools',
      'git push: Push commits to a remote repository. Like: Force a push, overwriting remote changes; Send local changes to a remote.',
      'ls: List directory contents.',
    ].join('\n'));
  });

  it('looks through wrappers and variable assignments, names a tool once, and drops a version suffix', () => {
    expect(render({ type: 'bash', metadata: { command: 'sudo -E docker ps; FOO=1 docker rm x\npython3.12 run.py' } })).toBe([
      'bash',
      'sudo -E docker ps; FOO=1 docker rm x\npython3.12 run.py',
      '# tools',
      'docker: Manage containers and images.',
      'python3.12: Python language interpreter.',
    ].join('\n'));
  });

  it('adds no dictionary lines to a command too long for them to reach the model', () => {
    const command = `git push origin main; node -e "${';a=1'.repeat(40_000)}"`;
    const started = performance.now();
    expect(render({ type: 'bash', metadata: { command } })).toBe(`bash\n${command}`);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('leaves a command of unknown tools as it is', () => {
    expect(render({ type: 'bash', metadata: { command: 'echo done && frobnicate --all' } })).toBe('bash\necho done && frobnicate --all');
  });

  it('writes a file change as its path and diff, several paths in a row', () => {
    expect(render({ type: 'edit', metadata: { filePath: 'a.txt', diff: '- old\n+ new' } })).toBe('edit\nfiles: a.txt\n- old\n+ new');
    expect(render({ type: 'edit', metadata: { filePath: ['a.txt', 'b.txt'], diff: '' } })).toBe('edit\nfiles: a.txt, b.txt\n');
    expect(render({ type: 'edit', metadata: { diff: '+ x' } })).toBe('edit\nfiles: None\n+ x');
  });

  it('writes a web fetch as its address', () => {
    expect(render({ type: 'webfetch', metadata: { url: 'https://example.com/a', method: 'POST' } })).toBe('webfetch\nhttps://example.com/a');
  });

  it('writes any other action the way Python prints JSON', () => {
    expect(render({ type: 'mcp', metadata: { tool: 'notes_add', arguments: { text: 'привіт "світ"', tags: ['a', 'b'], n: 3, ok: true, none: null } } }))
      .toBe('mcp\n{"tool": "notes_add", "arguments": {"text": "привіт \\"світ\\"", "tags": ["a", "b"], "n": 3, "ok": true, "none": null}}');
  });
});
