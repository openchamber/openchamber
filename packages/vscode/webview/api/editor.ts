
import { sendBridgeMessage } from './bridge';
import type { EditorAPI } from '@openchamber/ui/lib/api/types';

export const createVSCodeEditorAPI = (): EditorAPI => ({
  openFile: async (path: string, line?: number, column?: number) => {
    await sendBridgeMessage('editor:openFile', { path, line, column });
  },
  revealDirectory: async (path: string) => {
    await sendBridgeMessage('editor:revealDirectory', { path });
  },
  openDiff: async (original: string, modified: string, label?: string, options?: { line?: number; patch?: string; snapshot?: boolean }) => {
    await sendBridgeMessage('editor:openDiff', {
      original,
      modified,
      label,
      line: options?.line,
      patch: options?.patch,
      snapshot: options?.snapshot,
    });
  },
});
