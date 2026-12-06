import { expect, test } from 'bun:test';
import { localProjectRootOf, registerLocalProjects } from './localProjectRoots';

test('a file belongs to the deepest registered project holding it, a drive root included', () => {
  registerLocalProjects(() => [{ path: 'D:/' }, { path: '/Users/me/app' }, { path: '/Users/me/app/packages/web' }, { path: '/' }]);
  try {
    expect([
      localProjectRootOf('D:/work/notes.md'),
      localProjectRootOf('/Users/me/app/packages/web/src/a.ts'),
      localProjectRootOf('/Users/me/application/a.ts'),
    ]).toEqual(['D:/', '/Users/me/app/packages/web', '/']);
  } finally {
    registerLocalProjects(() => []);
  }
});
