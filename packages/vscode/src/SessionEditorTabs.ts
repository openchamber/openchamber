import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  vscodeSessionEditorStateSchema,
  type VSCodeSessionEditorState,
} from '../../ui/src/lib/vscodeSessionEditorState';

const scheme = 'openchamber-session';
const statePrefix = 'sessionEditorTab:';
const recentlyClosedKey = 'recentlyClosedSessionEditorTabs';
const recentlyClosedLimit = 20;
const rememberedTabsSchema = z.array(z.string().startsWith(statePrefix));
const stateKey = (uri: vscode.Uri) => `${statePrefix}${uri.authority}`;
const tabResource = (tab: vscode.Tab): vscode.Uri | undefined => {
  const input = tab.input;
  if (input instanceof vscode.TabInputCustom
    && input.viewType === SessionEditorTabs.viewType && input.uri.scheme === scheme) return input.uri;
};

type TabDocument = vscode.CustomDocument & { state: VSCodeSessionEditorState };

export class SessionEditorTabs {
  static readonly viewType = 'openchamber.sessionTab';
  private readonly opening = new Set<string>();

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
    const editor = vscode.window.registerCustomEditorProvider(SessionEditorTabs.viewType, provider, {
      webviewOptions: { retainContextWhenHidden: true },
    });
    const tabs = vscode.window.tabGroups.onDidChangeTabs(({ closed }) => {
      void this.retainClosedTabs(closed).catch(() => console.warn('[OpenChamber] Could not prune closed session tabs'));
    });
    return { dispose: () => { tabs.dispose(); editor.dispose(); } };
  }

  private async retainClosedTabs(closed: readonly vscode.Tab[]): Promise<void> {
    const closedKeys = closed.flatMap((tab) => {
      const uri = tabResource(tab);
      return uri ? [stateKey(uri)] : [];
    });
    if (!closedKeys.length) return;

    const previous = rememberedTabsSchema.safeParse(this.workspaceState.get(recentlyClosedKey));
    const recent = [...new Set([...(previous.success ? previous.data.filter((key) => !closedKeys.includes(key)) : []), ...closedKeys])]
      .slice(-recentlyClosedLimit);
    const keep = new Set([...recent, ...this.opening]);
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        const uri = tabResource(tab);
        if (uri) keep.add(stateKey(uri));
      }
    }
    await Promise.all([
      this.workspaceState.update(recentlyClosedKey, recent),
      ...this.workspaceState.keys().filter((key) => key.startsWith(statePrefix) && !keep.has(key))
        .map((key) => this.workspaceState.update(key, undefined)),
    ]);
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
        const uri = tabResource(tab);
        if (!uri) continue;
        const state = this.read(uri);
        if (state?.kind === 'session' && state.sessionId === sessionId) {
          return { uri, column: group.viewColumn };
        }
      }
    }
    return undefined;
  }

  async create(state: VSCodeSessionEditorState, title: string): Promise<vscode.Uri> {
    const label = title.replace(/[/\\]/g, '∕').slice(0, 200);
    const uri = vscode.Uri.from({ scheme, authority: randomUUID(), path: `/openchamber-session-editor/${label}` });
    const column = vscode.window.tabGroups.activeTabGroup.viewColumn;
    const key = stateKey(uri);
    this.opening.add(key);
    try {
      await this.update(uri, state);
      await this.reveal(uri, column);
    } catch (error) {
      await this.workspaceState.update(key, undefined);
      throw error;
    } finally {
      this.opening.delete(key);
    }
    return uri;
  }

  async reveal(uri: vscode.Uri, column: vscode.ViewColumn): Promise<void> {
    await vscode.commands.executeCommand('vscode.openWith', uri, SessionEditorTabs.viewType, { viewColumn: column, preview: false });
  }
}
