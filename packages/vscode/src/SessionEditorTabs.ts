import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import {
  vscodeSessionEditorStateSchema,
  type VSCodeSessionEditorState,
} from '../../ui/src/lib/vscodeSessionEditorState';

const scheme = 'openchamber-session';
const stateKey = (uri: vscode.Uri) => `sessionEditorTab:${uri.authority}`;

type TabDocument = vscode.CustomDocument & { state: VSCodeSessionEditorState };

export class SessionEditorTabs {
  static readonly viewType = 'openchamber.sessionTab';

  constructor(private readonly workspaceState: vscode.Memento) {}

  register(resolve: (uri: vscode.Uri, state: VSCodeSessionEditorState, panel: vscode.WebviewPanel) => void): vscode.Disposable {
    const provider: vscode.CustomReadonlyEditorProvider<TabDocument> = {
      openCustomDocument: (uri) => {
        const state = this.read(uri);
        if (!state) throw new Error('Missing OpenChamber session tab state');
        return { uri, state, dispose() {} };
      },
      resolveCustomEditor: (document, panel) => resolve(document.uri, document.state, panel),
    };
    return vscode.window.registerCustomEditorProvider(SessionEditorTabs.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    });
  }

  private read(uri: vscode.Uri): VSCodeSessionEditorState | undefined {
    if (uri.scheme !== scheme) return undefined;
    const result = vscodeSessionEditorStateSchema.safeParse(this.workspaceState.get(stateKey(uri)));
    return result.success ? result.data : undefined;
  }

  async update(uri: vscode.Uri, state: VSCodeSessionEditorState): Promise<void> {
    await this.workspaceState.update(stateKey(uri), state);
  }

  findSession(sessionId: string): { uri: vscode.Uri; column: vscode.ViewColumn } | undefined {
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const input = tab.input;
        if (!(input instanceof vscode.TabInputCustom) || input.viewType !== SessionEditorTabs.viewType) continue;
        const state = this.read(input.uri);
        if (state?.kind === 'session' && state.sessionId === sessionId) {
          return { uri: input.uri, column: group.viewColumn };
        }
      }
    }
    return undefined;
  }

  async create(state: VSCodeSessionEditorState, title: string): Promise<vscode.Uri> {
    const label = title.replace(/[/\\]/g, '∕').slice(0, 200);
    const uri = vscode.Uri.from({ scheme, authority: randomUUID(), path: `/openchamber-session-editor/${label}` });
    const column = vscode.window.tabGroups.activeTabGroup.viewColumn;
    await this.update(uri, state);
    try {
      await this.reveal(uri, column);
    } catch (error) {
      await this.workspaceState.update(stateKey(uri), undefined);
      throw error;
    }
    return uri;
  }

  async reveal(uri: vscode.Uri, column: vscode.ViewColumn): Promise<void> {
    await vscode.commands.executeCommand('vscode.openWith', uri, SessionEditorTabs.viewType, { viewColumn: column, preview: false });
  }
}
