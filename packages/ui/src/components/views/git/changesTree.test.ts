import { expect, test } from 'bun:test';
import { buildChangesTree } from './changesTree';

test('keeps a folder whose name starts with a space apart from its twin, and lists a file named only with spaces', () => {
  const files = [' dir/a.ts', 'dir/a.ts', '  '].map((path) => ({ path, index: ' ', working_dir: 'M' }));
  const root = buildChangesTree(files);
  expect([[...root.children.keys()], root.directFiles.map((file) => file.path)]).toEqual([[' dir', 'dir'], ['  ']]);
});
