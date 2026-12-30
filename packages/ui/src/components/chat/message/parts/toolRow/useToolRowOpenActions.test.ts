import { expect, test } from 'bun:test';
import type { EditorAPI, RuntimeAPIs } from '@/lib/api/types';
import type { ToolPart } from '@/lib/opencode/model';
import { toolChangeMetadata } from '../../../lib/toolChanges';
import { getDiffPatchEntries, getToolFallbackDiff } from '../toolDiffUtils';
import { createToolRowOpenActions } from './useToolRowOpenActions';

const edit = (output: string): ToolPart => ({
    id: 'call', callID: 'call', type: 'tool', tool: 'edit', messageID: 'message', sessionID: 'session',
    state: { status: 'completed', input: { path: 'x' }, output, metadata: {}, time: { start: 1, end: 2 } },
});
const header = '--- a/x\n+++ b/x\n';

test('the row and its quick open send VS Code the same patch with blank context lines restored', () => {
    const patches: (string | undefined)[] = [];
    const editor: EditorAPI = {
        openFile: async () => undefined,
        openDiff: async (_original, _modified, _label, options) => { patches.push(options?.patch); },
    };
    const part = edit(`${header}@@ -1,3 +1,3 @@\n-a\n+b\n\n c\n`);
    const actions = createToolRowOpenActions({
        part, normalizedPartTool: 'edit', input: part.state.input, metadata: toolChangeMetadata(part),
        currentDirectory: '/project', isTaskTool: false, onToggle: () => undefined,
    }, { editor, runtime: { isVSCode: true } } as RuntimeAPIs, null);
    const target = {} as EventTarget & Element;
    actions.handleMainKeyDown({ target, currentTarget: target, key: 'Enter', preventDefault() {}, stopPropagation() {} });
    actions.handleQuickOpen({ stopPropagation() {} });
    const restored = `${header}@@ -1,3 +1,3 @@\n-a\n+b\n \n c\n`;
    expect(patches).toEqual([restored, restored]);
});

test('the preview keeps a blank context line that ends the patch', () => {
    const changes = toolChangeMetadata(edit(`${header}@@ -1,2 +1,2 @@\n-a\n+b\n\n`));
    const [entry] = getDiffPatchEntries(changes, getToolFallbackDiff(changes), (path) => path);
    expect(entry.patch).toContain('@@ -1,2 +1,2 @@\n-a\n+b\n ');
});
