import path from 'node:path';

import { expect, it } from 'vitest';

import { samePath } from './same-path.js';

const project = path.resolve('Projects', 'repo');
const otherCase = path.resolve('projects', 'repo');

it.each(['win32', 'darwin'])('takes a path in another letter case as the same folder on %s', (platform) => {
  expect(samePath(project, otherCase, platform)).toBe(true);
  expect(samePath(project, path.resolve('projects', 'other'), platform)).toBe(false);
});

it('tells letter case apart on other systems', () => {
  expect(samePath(project, otherCase, 'linux')).toBe(false);
  expect(samePath(`${project}${path.sep}`, project, 'linux')).toBe(true);
});
