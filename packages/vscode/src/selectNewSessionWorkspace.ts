import * as vscode from 'vscode';
import type { OpenCodeManager } from './opencode';
import { resolveWorkspaceFolders } from './workspaceResolver';

export async function selectNewSessionWorkspace(manager: OpenCodeManager | undefined, directory?: string) {
  const candidates = resolveWorkspaceFolders(vscode.workspace.workspaceFolders ?? []);
  if (!directory && candidates.length === 0) return { directory: undefined, workspaceFolders: candidates };

  const folderPath = directory || (candidates.length === 1
    ? candidates[0].path
    : (await vscode.window.showQuickPick(
      candidates.map((folder) => ({ label: folder.name, description: folder.path, path: folder.path })),
      { placeHolder: 'Select a workspace folder for this session', matchOnDescription: true },
    ))?.path);
  if (!folderPath) return undefined;

  if (manager) {
    const result = await manager.setWorkingDirectory(folderPath);
    if (!result.success) {
      void vscode.window.showErrorMessage(`OpenChamber: ${result.error}`);
      return undefined;
    }
  }

  const workspaceFolders = candidates.some((folder) => folder.path === folderPath)
    ? candidates
    : [...candidates, { name: folderPath.split(/[\\/]/).filter(Boolean).pop() ?? folderPath, path: folderPath }];
  return { directory: folderPath, workspaceFolders };
}
