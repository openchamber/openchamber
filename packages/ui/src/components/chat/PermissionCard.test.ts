import { describe, expect, test } from 'bun:test';

import { getVisiblePermissionPatterns } from './permissionCardPatterns';
import { permissionFilePreviewsSchema } from './permissionFilePreviews';
import type { Part, ToolPart } from '@/lib/opencode/model';
import { canSavePermission, describeSavePatterns, permissionSummaryMetadataSchema, shellCommandOfCall, summarizePermission } from './permissionSummary';
import { permissionShortcutReply } from './usePermissionResponse';

describe('permission file previews', () => {
  test('reads edit and new-file patches from OpenCode FileDiff.Info entries', () => {
    const files = [
      { file: '/repo/existing.ts', patch: '@@ -1 +1 @@\n-old\n+new', additions: 1, deletions: 1, status: 'modified' },
      { file: '/repo/new.ts', patch: '@@ -0,0 +1 @@\n+created', additions: 1, deletions: 0, status: 'added' },
    ];
    expect(permissionFilePreviewsSchema.parse(files)).toEqual(files.map(({ file, patch }) => ({ file, patch })));
  });

  test('keeps valid files when another entry is malformed', () => {
    const valid = { file: '/repo/a.ts', patch: '@@ -0,0 +1 @@\n+ok' };
    expect(permissionFilePreviewsSchema.parse([null, { file: 'bad', patch: 42 }, valid, { file: 'empty', patch: '' }])).toEqual([valid]);
  });

  test('leaves legacy metadata and invalid lists to the existing preview path', () => {
    expect(permissionFilePreviewsSchema.parse(undefined)).toEqual([]);
    expect(permissionFilePreviewsSchema.parse({ diff: 'legacy' })).toEqual([]);
    expect(permissionFilePreviewsSchema.parse([])).toEqual([]);
  });
});

describe('getVisiblePermissionPatterns', () => {
  test('omits a pattern already rendered as the bash command', () => {
    const command = 'bunx eslint "src/components/session/SessionSidebar.tsx"';

    expect(getVisiblePermissionPatterns([command], command)).toEqual([]);
  });

  test('preserves distinct permission patterns', () => {
    const command = 'bunx eslint "src/components/session/SessionSidebar.tsx"';

    expect(getVisiblePermissionPatterns(['bunx eslint *', command], command)).toEqual(['bunx eslint *']);
  });

  test('omits subcommand patterns already contained in a multiline or piped command', () => {
    const command = "python3 - <<'PY' 2>&1 | head -20\nimport sys\nprint(sys.version)\nPY";

    expect(getVisiblePermissionPatterns(["python3 - <<'PY' 2>&1", 'head -20'], command)).toEqual([]);
  });

  test('keeps a pattern that only appears inside a quoted argument', () => {
    const command = "printf '%s\\n' 'echo from hook'";

    expect(getVisiblePermissionPatterns(['echo from hook'], command)).toEqual(['echo from hook']);
  });
});

describe('summarizePermission', () => {
  test('shows an external directory without its glob and names the file that triggered it', () => {
    const metadata = permissionSummaryMetadataSchema.parse({ filepath: '/home/me/.config/app/themes/jade.json', parentDir: '/home/me/.config/app/themes' });
    const summary = summarizePermission('external_directory', ['/home/me/.config/app/themes/*'], metadata, true);
    expect(summary.titleKey).toBe('chat.permissionCard.summary.externalDirectory');
    expect(summary.targets).toEqual([{ value: '/home/me/.config/app/themes', isPath: true, file: 'jade.json' }]);
    expect(summary.metadataExplained).toBe(true);
  });

  test('names an any-folder request in words instead of a bare "*"', () => {
    const summary = summarizePermission('external_directory', ['*'], permissionSummaryMetadataSchema.parse(undefined), false);
    expect(summary.targets).toEqual([{ value: '*', isPath: false, labelKey: 'chat.permissionCard.summary.anyFolderOutsideProject' }]);
  });

  test('keeps the raw details available for tools it cannot explain', () => {
    const summary = summarizePermission('linear_create_issue', ['*'], permissionSummaryMetadataSchema.parse({ title: 'x' }), true);
    expect(summary).toEqual({ titleKey: 'chat.permissionCard.summary.tool', tool: 'linear_create_issue', targets: [], metadataExplained: false });
  });

  test('reports a search scope and ignores malformed metadata', () => {
    expect(summarizePermission('grep', ['TODO'], permissionSummaryMetadataSchema.parse({ path: 'src' }), true).scope).toBe('src');
    expect(summarizePermission('glob', ['*.ts'], permissionSummaryMetadataSchema.parse({ path: 42 }), true).scope).toBeUndefined();
  });
});

describe('shellCommandOfCall', () => {
  const toolPart = (callID: string, tool: string, input: ToolPart['state']['input']): Part => ({
    id: callID, sessionID: 'ses_1', messageID: 'msg_1', type: 'tool', callID, tool,
    state: { status: 'running', input, time: { start: 1 } },
  });

  test('finds the command of the shell call that raised the request', () => {
    const parts = [toolPart('call_1', 'read', { filePath: '/etc/hosts' }), toolPart('call_2', 'shell', { command: 'find ~/Library/Logs -name "*.log' })];
    expect(shellCommandOfCall(parts, 'call_2')).toBe('find ~/Library/Logs -name "*.log');
    expect(shellCommandOfCall([toolPart('call_3', 'runtime.shell:2', { command: 'pwd' })], 'call_3')).toBe('pwd');
    expect(shellCommandOfCall([toolPart('call_3', 'mcp_shell', { command: 'pwd' })], 'call_3')).toBeNull();
  });

  // undefined sends the card to read the message from OpenCode; null settles it without a command.
  test('tells a call that is not loaded yet from one that has no shell command', () => {
    expect(shellCommandOfCall(undefined, 'call_2')).toBeUndefined();
    expect(shellCommandOfCall([toolPart('call_1', 'shell', { command: 'ls' })], 'call_2')).toBeUndefined();
    expect(shellCommandOfCall([toolPart('call_1', 'read', { command: 'ls' })], 'call_1')).toBeNull();
    expect(shellCommandOfCall([toolPart('call_1', 'shell', { command: '  ' })], 'call_1')).toBeNull();
  });
});

describe('describeSavePatterns', () => {
  test('hides a whole-capability save and shows directories without globs', () => {
    expect(describeSavePatterns('read', ['*'])).toEqual([]);
    expect(describeSavePatterns('external_directory', ['/home/me/.config/*'])).toEqual(['/home/me/.config']);
    expect(describeSavePatterns('shell', ['git *'])).toEqual(['git *']);
  });
});

describe('always allow without anything to save', () => {
  // OpenCode's question tool asks with no `save`; an "always" reply then saves nothing.
  test('offers always only when the request has patterns to save', () => {
    expect(canSavePermission(undefined)).toBe(false);
    expect(canSavePermission([])).toBe(false);
    expect(canSavePermission(['*'])).toBe(true);
    expect(canSavePermission(['git *'])).toBe(true);
  });

  // SAFETY: shortcut matching reads only the fields set here.
  const press = (key: string, shiftKey = false, modifiers: Partial<KeyboardEvent> = {}) => ({
    key, code: key, shiftKey, altKey: true, metaKey: false, ctrlKey: false, ...modifiers,
  }) as KeyboardEvent;

  test('Alt+Shift+Enter sends nothing when there is nothing to save', () => {
    expect(permissionShortcutReply(press('Enter', true), false)).toBeNull();
    expect(permissionShortcutReply(press('Enter'), false)).toBe('once');
    expect(permissionShortcutReply(press('Backspace'), false)).toBe('reject');
  });

  test('Alt+Shift+Enter still answers always when there is something to save', () => {
    expect(permissionShortcutReply(press('Enter', true), true)).toBe('always');
    expect(permissionShortcutReply(press('Enter'), true)).toBe('once');
    expect(permissionShortcutReply(press('Enter', false, { altKey: false }), true)).toBeNull();
    expect(permissionShortcutReply(press('Enter', false, { metaKey: true }), true)).toBeNull();
  });

  test('rebinding moves the reply to the new key and frees the old one', () => {
    const overrides = { permission_allow_once: 'alt+y', permission_deny: '__unassigned__' };
    expect(permissionShortcutReply(press('y', false, { code: 'KeyY' }), false, overrides)).toBe('once');
    expect(permissionShortcutReply(press('Enter'), false, overrides)).toBeNull();
    expect(permissionShortcutReply(press('Backspace'), false, overrides)).toBeNull();
  });
});
