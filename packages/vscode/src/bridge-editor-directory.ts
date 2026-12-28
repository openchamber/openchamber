import * as vscode from 'vscode';
import { z } from 'zod';

import type { BridgeResponse } from './bridge';

export const editorDirectoryRequestSchema = z.object({ path: z.string().min(1) });

export const revealEditorDirectory = async (id: string, type: string, path: string): Promise<BridgeResponse> => {
  try {
    await vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(path));
    return { id, type, success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error);
    return { id, type, success: false, error: errorMessage };
  }
};
