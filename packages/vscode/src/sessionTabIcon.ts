import * as vscode from 'vscode';
import { isSessionBusy, onSessionBusyChange } from './sessionActivityWatcher';

type SessionTab = {
  panel: vscode.WebviewPanel;
  sessionId: string | null;
  shownSessionId?: string | null;
};

const shownSessionId = (tab: SessionTab) => (tab.shownSessionId === undefined ? tab.sessionId : tab.shownSessionId);

export const setPanelIcon = (extensionUri: vscode.Uri, panel: vscode.WebviewPanel, running = false): void => {
  panel.iconPath = {
    light: vscode.Uri.joinPath(extensionUri, 'assets', running ? 'running-light.svg' : 'icon.svg'),
    dark: vscode.Uri.joinPath(extensionUri, 'assets', running ? 'running-dark.svg' : 'icon-titlebar.svg'),
  };
};

export const refreshSessionTabIcon = (extensionUri: vscode.Uri, tab: SessionTab): void => {
  const sessionId = shownSessionId(tab);
  setPanelIcon(extensionUri, tab.panel, sessionId !== null && isSessionBusy(sessionId));
};

export const watchSessionTabIcons = (extensionUri: vscode.Uri, tabs: () => Iterable<SessionTab>) =>
  onSessionBusyChange((sessionId) => {
    for (const tab of tabs()) {
      if (shownSessionId(tab) === sessionId) refreshSessionTabIcon(extensionUri, tab);
    }
  });
