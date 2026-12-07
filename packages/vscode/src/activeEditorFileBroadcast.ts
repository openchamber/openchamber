import * as vscode from 'vscode';
import { normalizeWindowsDriveLetter } from './pathUtils';

type ActiveEditorFile = {
  filePath: string;
  fileName: string;
  relativePath: string;
  fileSize: number | null;
  selection: { startLine: number; endLine: number; text: string } | null;
};

const sameFile = (a: ActiveEditorFile | null, b: ActiveEditorFile): boolean => a !== null
  && a.filePath === b.filePath
  && a.fileName === b.fileName
  && a.relativePath === b.relativePath
  && a.fileSize === b.fileSize
  && a.selection?.startLine === b.selection?.startLine
  && a.selection?.endLine === b.selection?.endLine
  && a.selection?.text === b.selection?.text;

export class ActiveEditorFileBroadcast implements vscode.Disposable {
  private lastFile: ActiveEditorFile | null = null;
  private selectionTimer: ReturnType<typeof setTimeout> | undefined;
  private clearTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly subscriptions: vscode.Disposable[];

  constructor(
    private readonly hasRecipients: () => boolean,
    private readonly send: (file: ActiveEditorFile | null) => void,
  ) {
    this.subscriptions = [
      vscode.window.onDidChangeActiveTextEditor(() => void this.refresh()),
      vscode.window.onDidChangeTextEditorSelection(() => {
        clearTimeout(this.selectionTimer);
        this.selectionTimer = setTimeout(() => void this.refresh(), 150);
      }),
    ];
  }

  async refresh(): Promise<void> {
    if (!this.hasRecipients()) return;
    const editor = vscode.window.activeTextEditor;
    clearTimeout(this.clearTimer);
    if (!editor || editor.document.uri.scheme !== 'file') {
      this.clearTimer = setTimeout(() => {
        if (!this.hasRecipients() || !this.lastFile) return;
        this.lastFile = null;
        this.send(null);
      }, 200);
      return;
    }

    const uri = editor.document.uri;
    const fileSize = await vscode.workspace.fs.stat(uri).then(({ size }) => size, () => null);
    if (vscode.window.activeTextEditor?.document.uri.toString() !== uri.toString() || !this.hasRecipients()) return;

    const selection = editor.selection.isEmpty ? null : {
      startLine: editor.selection.start.line + 1,
      endLine: editor.selection.end.line + 1,
      text: editor.document.getText(editor.selection),
    };
    const file = {
      filePath: normalizeWindowsDriveLetter(uri.fsPath),
      fileName: uri.fsPath.replace(/\\/g, '/').split('/').pop() || '',
      relativePath: vscode.workspace.asRelativePath(uri, false),
      fileSize,
      selection,
    };
    if (sameFile(this.lastFile, file)) return;
    this.lastFile = file;
    this.send(file);
  }

  dispose(): void {
    clearTimeout(this.selectionTimer);
    clearTimeout(this.clearTimer);
    for (const subscription of this.subscriptions) subscription.dispose();
  }
}
