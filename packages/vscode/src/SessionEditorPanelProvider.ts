import * as vscode from 'vscode';
import { randomUUID } from 'node:crypto';
import { scheduleCachedStateRetries } from './webviewCachedStateRetry';
import { handleBridgeMessage, type BridgeRequest, type BridgeResponse } from './bridge';
import { getThemeKindName } from './theme';
import type { OpenCodeManager, ConnectionStatus } from './opencode';
import { getWebviewShikiThemes } from './shikiThemes';
import { getWebviewHtml } from './webviewHtml';
import { openSseProxy } from './sseProxy';
import { resolveWebviewDevServerUrl } from './webviewDevServer';
import { normalizeWindowsDriveLetter } from './pathUtils';
import { resolveWorkspaceFolders } from './workspaceResolver';
import { pickActivePanelId } from './activePanelRouting';
import { broadcastRemoval, drainPending } from './inlineCommentSelection';
import type { LineCommentMessage } from './InlineCommentThreads';
import type { VSCodeSettingsNavigation } from '../../ui/src/lib/settings/vscodeNavigation';
import type {
  VSCodeSessionDraft,
  VSCodeSessionEditorState,
} from '../../ui/src/lib/vscodeSessionEditorState';
import { SessionEditorTabs } from './SessionEditorTabs';
import { ActiveEditorFileBroadcast } from './activeEditorFileBroadcast';
import { clearSettingsShortcutFocus, handleSettingsShortcutFocus } from './settingsShortcutFocus';
import {
  allowedVSCodeCommandSchema,
  commandEnvelopeSchema,
  settingsReadyCommandSchema,
  updateSessionEditorTitleCommandSchema,
} from './bridge-vscode-policy';
import { refreshSessionTabIcon, setPanelIcon, watchSessionTabIcons } from './sessionTabIcon';

const t = vscode.l10n.t;

type LineCommentPayload = {
  draftId?: string;
  filePath: string;
  relativePath: string;
  source: 'diff' | 'file';
  side?: 'original' | 'modified';
  startLine: number;
  endLine: number;
  code: string;
  language: string;
  comment: string;
};

type SessionPanelState = {
  kind: 'session';
  id: string;
  sessionId: string | null;
  resource?: vscode.Uri;
  panel: vscode.WebviewPanel;
  sseStreams: Map<string, AbortController>;
  pendingLineComments: LineCommentPayload[];
  pendingCommands: PanelCommand[];
  pendingNavigation?: { sessionId: string; target: TabNavigation };
  selectedSessionId?: string;
  shownSessionId?: string | null;
  webviewReady?: boolean;
};

type PanelCommand = {
  type: 'command';
  command: string;
  payload?: SelectionAttachment | { prompt: string } | { files: FileAttachment[] } | { sessionId: string; messageId: string } | { runKey: string | null };
};

type TabNavigation = { messageId: string } | { runKey: string | null };

type SelectionAttachment = { filePath: string; filename: string; text: string };
type FileAttachment = { filePath: string; fileName: string; fileSize: number | null };

type SettingsPanelState = {
  kind: 'settings';
  panel: vscode.WebviewPanel;
  sseStreams: Map<string, AbortController>;
  ready: boolean;
  pendingNavigation: VSCodeSettingsNavigation | null;
};

type EditorPanelState = SessionPanelState | SettingsPanelState;

export class SessionEditorPanelProvider {
  public static readonly viewType = 'openchamber.sessionEditor';

  private _cachedStatus: ConnectionStatus = 'connecting';
  private _cachedError?: string;
  private _sseCounter = 0;
  private _panels = new Map<string, SessionPanelState>();
  private _settingsPanel: SettingsPanelState | null = null;
  private readonly _tabs: SessionEditorTabs;
  private readonly _openingSessionTabs = new Map<string, Promise<SessionPanelState | undefined>>();
  private _lastActivePanelId: string | null = null;
  private readonly _activeEditorFile: ActiveEditorFileBroadcast;
  private readonly _webviewDevServerUrl: string | null;

  private _scheduleCachedStateRetries(entry: EditorPanelState): void {
    scheduleCachedStateRetries({
      target: entry.panel,
      getCurrent: () => entry.kind === 'settings' ? this._settingsPanel?.panel : this._panels.get(entry.id)?.panel,
      isConnected: () => this._cachedStatus === 'connected',
      send: () => this._sendCachedStateToPanel(entry),
    });
  }

  constructor(
    private readonly _context: vscode.ExtensionContext,
    private readonly _extensionUri: vscode.Uri,
    private readonly _openCodeManager?: OpenCodeManager,
    private readonly _sessionTabs = false,
  ) {
    this._webviewDevServerUrl = resolveWebviewDevServerUrl(this._context);
    this._tabs = new SessionEditorTabs(_context.workspaceState);

    this._activeEditorFile = new ActiveEditorFileBroadcast(
      () => this._panels.size > 0,
      (payload) => {
        for (const entry of this._panels.values()) {
          void entry.panel.webview.postMessage({ type: 'command', command: 'activeEditorFile', payload });
        }
      },
    );
    this._context.subscriptions.push(this._activeEditorFile);

    this._context.subscriptions.push(watchSessionTabIcons(this._extensionUri, () => this._panels.values()));
  }

  public async createOrShowNewSession(directory?: string, draft?: VSCodeSessionDraft): Promise<void> {
    await this._openDraftPanel(t('New Session'), { ...draft, directory });
  }

  public showSettings(navigation?: VSCodeSettingsNavigation): void {
    const existing = this._settingsPanel;
    if (existing) {
      existing.panel.reveal(existing.panel.viewColumn ?? vscode.ViewColumn.One);
      if (navigation) existing.pendingNavigation = navigation;
      this._sendSettingsNavigation(existing);
      return;
    }

    const panel = this._newPanel('openchamber.settings', t('Settings'), vscode.ViewColumn.One);
    const state: SettingsPanelState = {
      kind: 'settings', panel, sseStreams: new Map(), ready: false,
      pendingNavigation: navigation ?? null,
    };
    this._settingsPanel = state;
    this._bindPanel(state);
    panel.webview.html = this._getHtmlForWebview(
      panel.webview, null, undefined,
      navigation?.directory ?? this._openCodeManager?.getWorkingDirectory(), 'settings',
    );
  }

  public closeSettings(): void {
    this._settingsPanel?.panel.dispose();
  }

  private _sendSettingsNavigation(state: SettingsPanelState): void {
    if (!state.ready || !state.pendingNavigation) return;
    void state.panel.webview.postMessage({
      type: 'command', command: 'showSettings', payload: state.pendingNavigation,
    });
    state.pendingNavigation = null;
  }

  private _allPanels(): EditorPanelState[] {
    const panels: EditorPanelState[] = [...this._panels.values()];
    if (this._settingsPanel) panels.push(this._settingsPanel);
    return panels;
  }

  private _postResponse(state: EditorPanelState, response: BridgeResponse): void {
    const current = state.kind === 'settings' ? this._settingsPanel : this._panels.get(state.id);
    if (current !== state) return;
    void state.panel.webview.postMessage(response);
  }

  public async createOrShowParallelDraft(directory?: string): Promise<void> {
    await this._openDraftPanel(t('Run on several models'), { directory }, 'parallel');
  }

  private async _openDraftPanel(title: string, draft: VSCodeSessionDraft, composer?: 'parallel'): Promise<SessionPanelState | undefined> {
    const target: VSCodeSessionEditorState = { kind: 'draft', draft, composer };
    return this._sessionTabs ? this._openNativeTab(target, title) : this._createPanel(title, target);
  }

  public registerSessionTabs(): vscode.Disposable {
    return this._tabs.register((uri, target, panel) => {
      panel.webview.options = this._webviewOptions();
      setPanelIcon(this._extensionUri, panel);
      if (target.kind === 'draft') {
        panel.title = target.composer === 'parallel' ? t('Run on several models') : t('New Session');
      }
      this._attachSessionPanel(panel, target, uri);
    });
  }

  public async createOrShow(sessionId: string, title?: string, navigation: TabNavigation = { runKey: null }): Promise<void> {
    if (!sessionId || typeof sessionId !== 'string') {
      return;
    }

    const sessionTitle = title?.trim() ?? '';

    const nativeTab = this._tabs.findSession(sessionId);
    if (!this._sessionTabs && !nativeTab) {
      const existing = this._panels.get(sessionId);
      if (existing) {
        if (sessionTitle) existing.panel.title = sessionTitle;
        existing.panel.reveal(existing.panel.viewColumn ?? vscode.ViewColumn.Active);
      } else {
        this._createPanel(sessionTitle || t('Session'), { kind: 'session', sessionId });
      }
      return;
    }

    let opening = this._openingSessionTabs.get(sessionId);
    if (!opening) {
      opening = this._openNativeTab({ kind: 'session', sessionId }, sessionTitle || t('Session'), nativeTab)
        .finally(() => this._openingSessionTabs.delete(sessionId));
      this._openingSessionTabs.set(sessionId, opening);
    }
    const entry = await opening;
    if (!entry) return;
    if (sessionTitle) entry.panel.title = sessionTitle;
    entry.pendingNavigation = { sessionId, target: navigation };
    this._applyTabNavigation(entry);
  }

  private _applyTabNavigation(entry: SessionPanelState): void {
    const pending = entry.pendingNavigation;
    if (!pending || pending.sessionId !== entry.selectedSessionId) return;
    entry.pendingNavigation = undefined;
    if ('messageId' in pending.target) {
      this._postSessionCommand(entry, 'openRunOverview', { runKey: null });
      this._postSessionCommand(entry, 'focusSessionMessage', { sessionId: pending.sessionId, messageId: pending.target.messageId });
    } else {
      this._postSessionCommand(entry, 'openRunOverview', pending.target);
    }
  }

  private async _openNativeTab(
    target: VSCodeSessionEditorState,
    title: string,
    existing?: ReturnType<SessionEditorTabs['findSession']>,
  ): Promise<SessionPanelState | undefined> {
    if (existing) {
      const entry = this._panels.get(existing.uri.toString());
      if (entry) {
        entry.panel.reveal(existing.column);
        return entry;
      }
      await this._tabs.reveal(existing.uri, existing.column);
      return this._panels.get(existing.uri.toString());
    }
    const uri = await this._tabs.create(target, title);
    return this._panels.get(uri.toString());
  }

  private _newPanel(viewType: string, title: string, column: vscode.ViewColumn): vscode.WebviewPanel {
    const panel = vscode.window.createWebviewPanel(
      viewType,
      title,
      column,
      { ...this._webviewOptions(), retainContextWhenHidden: true },
    );
    setPanelIcon(this._extensionUri, panel);
    return panel;
  }

  private _webviewOptions(): vscode.WebviewOptions {
    return {
      enableScripts: true,
      localResourceRoots: [this._extensionUri, vscode.Uri.joinPath(this._extensionUri, 'dist')],
    };
  }

  private _createPanel(title: string, target: VSCodeSessionEditorState): SessionPanelState {
    const panel = this._newPanel(SessionEditorPanelProvider.viewType, title, vscode.ViewColumn.Beside);
    return this._attachSessionPanel(panel, target);
  }

  private _attachSessionPanel(panel: vscode.WebviewPanel, target: VSCodeSessionEditorState, resource?: vscode.Uri): SessionPanelState {
    const panelId = resource?.toString() ?? (target.kind === 'session' ? target.sessionId : randomUUID());
    const state: SessionPanelState = {
      kind: 'session',
      id: panelId,
      sessionId: target.kind === 'session' ? target.sessionId : null,
      resource,
      panel,
      sseStreams: new Map(),
      pendingLineComments: [],
      pendingCommands: [],
    };

    this._panels.set(panelId, state);
    if (panel.active) this._lastActivePanelId = panelId;

    this._bindPanel(state);
    refreshSessionTabIcon(this._extensionUri, state);
    panel.webview.html = this._getHtmlForWebview(
      panel.webview,
      state.sessionId,
      target.kind === 'draft' ? target.composer : undefined,
      target.kind === 'draft' ? target.draft.directory : undefined,
      'chat',
      target.kind === 'draft' ? target.draft : undefined,
      target.kind === 'draft' ? resource?.authority : undefined,
    );
    void this._activeEditorFile.refresh();
    return state;
  }

  private _postSessionCommand(state: SessionPanelState, command: string, payload?: PanelCommand['payload']): void {
    const message: PanelCommand = { type: 'command', command, payload };
    if (state.resource && !state.webviewReady) {
      state.pendingCommands.push(message);
      return;
    }
    void state.panel.webview.postMessage(message);
  }

  private _bindPanel(state: EditorPanelState): void {
    const panel = state.panel;
    const webview = panel.webview;

    void this.updateTheme(vscode.window.activeColorTheme.kind);
    this._sendCachedStateToPanel(state);
    this._scheduleCachedStateRetries(state);

    panel.onDidDispose(() => {
      clearSettingsShortcutFocus(webview);
      if (state.kind === 'session') {
        this._disposePanel(state.id);
      } else {
        for (const controller of state.sseStreams.values()) controller.abort();
        state.sseStreams.clear();
        if (this._settingsPanel === state) this._settingsPanel = null;
      }
    }, null, this._context.subscriptions);

    panel.onDidChangeViewState((event) => {
      if (!event.webviewPanel.visible) clearSettingsShortcutFocus(webview);
      if (state.kind === 'session' && event.webviewPanel.active) {
        this._lastActivePanelId = state.id;
      }
      this._postViewerState(state);
    }, null, this._context.subscriptions);

    panel.webview.onDidReceiveMessage(async (message: BridgeRequest) => {
      if (state.kind === 'settings' && message.type === 'vscode:command') {
        const envelope = commandEnvelopeSchema.safeParse(message.payload);
        if (envelope.success && envelope.data.command === 'openchamber.settingsReady') {
          if (this._settingsPanel !== state) return;
          if (!settingsReadyCommandSchema.safeParse(message.payload).success) {
            this._postResponse(state, { id: message.id, type: message.type, success: false, error: 'Invalid arguments for command: openchamber.settingsReady' });
            return;
          }
          state.ready = true;
          this._sendSettingsNavigation(state);
          this._postResponse(state, { id: message.id, type: message.type, success: true, data: { result: true } });
          return;
        }
      }
      if (handleSettingsShortcutFocus(message, webview, state.kind === 'settings' ? 'settings' : 'chat')) return;
      if (message.type === 'webview:ready') {
        clearSettingsShortcutFocus(webview);
        for (const controller of state.sseStreams.values()) {
          controller.abort();
        }
        state.sseStreams.clear();
        if (state.kind === 'settings') state.ready = false;
        if (state.kind === 'session') {
          state.selectedSessionId = undefined;
          state.shownSessionId = undefined;
          refreshSessionTabIcon(this._extensionUri, state);
        }
        this._sendCachedStateToPanel(state);
      }

      if (state.kind === 'session') {
        state.webviewReady = true;
        for (const pending of state.pendingCommands.splice(0)) {
          void webview.postMessage(pending);
        }
        for (const pending of drainPending(state.pendingLineComments)) {
          void panel.webview.postMessage({
            type: 'command',
            command: 'addLineComment',
            payload: { ...pending, targetSessionId: state.sessionId ?? undefined },
          });
        }
      }

      if (message.type === 'webview:ready') return;

      if (state.kind === 'session' && message.type === 'inlineComments:sync') {
        void vscode.commands.executeCommand('openchamber.internal.inlineCommentsSync', {
          snapshot: message.payload,
          surfaceId: state.id,
        });
        return;
      }

      if (message.type === 'restartApi') {
        await this._openCodeManager?.restart();
        return;
      }

      if (state.kind === 'session' && message.type === 'vscode:command') {
        const shown = allowedVSCodeCommandSchema.safeParse(message.payload);
        if (shown.success && shown.data.command === 'openchamber.setActiveSession' && this._panels.get(state.id) === state) {
          state.shownSessionId = shown.data.args[0] ?? null;
          refreshSessionTabIcon(this._extensionUri, state);
        }
        const envelope = commandEnvelopeSchema.safeParse(message.payload);
        if (envelope.success && envelope.data.command === 'openchamber.updateSessionEditorTitle') {
          if (this._panels.get(state.id) !== state) return;
          const parsed = updateSessionEditorTitleCommandSchema.safeParse(message.payload);
          if (!parsed.success) {
            this._postResponse(state, { id: message.id, type: message.type, success: false, error: 'Invalid arguments for command: openchamber.updateSessionEditorTitle' });
            return;
          }
          const [sessionId, rawTitle] = parsed.data.args;
          const title = rawTitle && rawTitle.trim().length > 0 ? rawTitle.trim() : t('Session');
          state.panel.title = title;
          if (state.resource && state.sessionId !== sessionId) {
            await this._tabs.update(state.resource, { kind: 'session', sessionId });
            state.sessionId = sessionId;
          }
          state.selectedSessionId = sessionId;
          this._applyTabNavigation(state);
          this._postResponse(state, { id: message.id, type: message.type, success: true, data: { result: true } });
          return;
        }
      }

      if (message.type === 'api:sse:start') {
        const response = await this._startSseProxy(message, state);
        this._postResponse(state, response);
        return;
      }

      if (message.type === 'api:sse:stop') {
        const response = await this._stopSseProxy(message, state);
        this._postResponse(state, response);
        return;
      }

      const response = await handleBridgeMessage(message, {
        manager: this._openCodeManager,
        context: this._context,
      });
      this._postResponse(state, response);

      if (message.type === 'api:config/settings:save' && response.success) {
        void vscode.commands.executeCommand('openchamber.internal.settingsSynced', response.data);
      }
    }, null, this._context.subscriptions);
  }

  public updateTheme(kind: vscode.ColorThemeKind) {
    const themeKind = getThemeKindName(kind);
    void getWebviewShikiThemes().then((shikiThemes) => {
      for (const entry of this._allPanels()) {
        entry.panel.webview.postMessage({
          type: 'themeChange',
          theme: { kind: themeKind, shikiThemes },
        });
      }
    });
  }

  public updateConnectionStatus(status: ConnectionStatus, error?: string) {
    this._cachedStatus = status;
    this._cachedError = error;

    for (const entry of this._allPanels()) {
      this._sendCachedStateToPanel(entry);
    }

    if (status === 'connected') {
      for (const entry of this._allPanels()) {
        this._scheduleCachedStateRetries(entry);
      }
    }
  }

  public notifySettingsSynced(settings: unknown): void {
    for (const entry of this._allPanels()) {
      entry.panel.webview.postMessage({
        type: 'command',
        command: 'settingsSynced',
        payload: settings,
      });
    }
  }

  public notifyPermissionAutoAcceptSynced(snapshot: unknown): void {
    for (const entry of this._allPanels()) {
      entry.panel.webview.postMessage({
        type: 'command',
        command: 'permissionAutoAcceptSynced',
        payload: snapshot,
      });
    }
  }

  public notifyViewerStateChanged(): void {
    for (const entry of this._allPanels()) {
      this._postViewerState(entry);
    }
  }

  public hasVisiblePanel(): boolean {
    for (const entry of this._panels.values()) {
      if (entry.panel.visible) return true;
    }
    return false;
  }

  private _postViewerState(entry: EditorPanelState): void {
    entry.panel.webview.postMessage({
      type: 'command',
      command: 'viewerStateChanged',
      payload: { windowFocused: vscode.window.state.focused, surfaceVisible: entry.panel.visible },
    });
  }

  private async _getActivePanelEntry(): Promise<SessionPanelState | undefined> {
    const panelId = pickActivePanelId(
      Array.from(this._panels.entries()).map(([id, entry]) => ({ id, active: entry.panel.active })),
      this._lastActivePanelId,
    );
    if (panelId) return this._panels.get(panelId);
    if (!this._sessionTabs) return undefined;

    const document = vscode.window.activeTextEditor?.document;
    const directory = document && vscode.workspace.getWorkspaceFolder(document.uri)?.uri.fsPath;
    return this._openDraftPanel(t('New Session'), { directory });
  }

  public async focusChatInput(): Promise<void> {
    const entry = await this._getActivePanelEntry();
    if (!entry) return;
    entry.panel.reveal(entry.panel.viewColumn ?? vscode.ViewColumn.Active);
    this._postSessionCommand(entry, 'focusChatInput');
  }

  public async addContextSelectionToActivePanel(selection: SelectionAttachment): Promise<boolean> {
    if (!selection.filePath.trim() || !selection.filename.trim() || !selection.text.trim()) {
      return false;
    }

    const entry = await this._getActivePanelEntry();
    if (!entry) {
      return false;
    }

    entry.panel.reveal(entry.panel.viewColumn ?? vscode.ViewColumn.Active, true);
    this._postSessionCommand(entry, 'addContextSelection', selection);
    return true;
  }

  public async addLineCommentToActivePanel(payload: LineCommentMessage): Promise<string | null> {
    if (!payload.relativePath.trim()) {
      return null;
    }

    const entry = await this._getActivePanelEntry();
    if (!entry) {
      return null;
    }

    entry.panel.reveal(entry.panel.viewColumn ?? vscode.ViewColumn.Active, !payload.openInComposer);

    if (!entry.webviewReady) {
      entry.pendingLineComments.push(payload);
      return entry.id;
    }

    void entry.panel.webview.postMessage({
      type: 'command',
      command: 'addLineComment',
      payload: { ...payload, targetSessionId: entry.sessionId ?? undefined },
    });
    return entry.id;
  }

  public removeLineComment(draftId: string): void {
    const targets = [...this._panels.values()].map((state) => ({
      pendingLineComments: state.pendingLineComments,
      notify: () => {
        void state.panel.webview.postMessage({
          type: 'command',
          command: 'removeLineComment',
          payload: { draftId },
        });
      },
    }));

    broadcastRemoval(targets, draftId);
  }

  public async createSessionWithPromptInActivePanel(prompt: string): Promise<boolean> {
    if (!prompt.trim()) {
      return false;
    }

    const entry = await this._getActivePanelEntry();
    if (!entry) {
      return false;
    }

    entry.panel.reveal(entry.panel.viewColumn ?? vscode.ViewColumn.Active, true);
    this._postSessionCommand(entry, 'createSessionWithPrompt', { prompt });
    return true;
  }

  public async addFileAttachmentsToActivePanel(files: FileAttachment[]): Promise<boolean> {
    const cleanedFiles = files.filter((entry) => entry.filePath.trim().length > 0 && entry.fileName.trim().length > 0);

    if (cleanedFiles.length === 0) {
      return false;
    }

    const entry = await this._getActivePanelEntry();
    if (!entry) {
      return false;
    }

    entry.panel.reveal(entry.panel.viewColumn ?? vscode.ViewColumn.Active, true);
    this._postSessionCommand(entry, 'addFileAttachments', { files: cleanedFiles });
    return true;
  }

  private _sendCachedStateToPanel(entry: EditorPanelState) {
    entry.panel.webview.postMessage({
      type: 'connectionStatus',
      status: this._cachedStatus,
      error: this._cachedError,
    });
    this._postViewerState(entry);
  }

  private _disposePanel(sessionId: string) {
    const entry = this._panels.get(sessionId);
    if (!entry) return;

    for (const controller of entry.sseStreams.values()) {
      controller.abort();
    }
    entry.sseStreams.clear();

    this._panels.delete(sessionId);
    if (this._lastActivePanelId === sessionId) {
      this._lastActivePanelId = null;
    }
  }

  private _buildSseHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Accept: 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      ...(extra || {}),
    };
  }

  private async _startSseProxy(message: BridgeRequest, entry: EditorPanelState): Promise<BridgeResponse> {
    const { id, type, payload } = message;

    const { path, headers, streamId: requestedStreamId } = (payload || {}) as { path?: string; headers?: Record<string, string>; streamId?: string };
    const normalizedPath = typeof path === 'string' && path.trim().length > 0 ? path.trim() : '/event';

    if (!this._openCodeManager) {
      return {
        id,
        type,
        success: true,
        data: { status: 503, headers: { 'content-type': 'application/json' }, streamId: null },
      };
    }

    const streamId = typeof requestedStreamId === 'string' && /^sse_webview_\d+_\d+$/.test(requestedStreamId)
      ? requestedStreamId
      : `sse_${++this._sseCounter}_${Date.now()}`;
    const controller = new AbortController();
    entry.sseStreams.set(streamId, controller);

    try {
      const start = await openSseProxy({
        manager: this._openCodeManager,
        path: normalizedPath,
        headers: this._buildSseHeaders(headers),
        signal: controller.signal,
        onChunk: (chunk) => {
          entry.panel?.webview?.postMessage({ type: 'api:sse:chunk', streamId, chunk });
        },
      });

      start.run
        .then(() => {
          entry.panel?.webview?.postMessage({ type: 'api:sse:end', streamId });
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            const messageText = error instanceof Error ? error.message : String(error);
            entry.panel?.webview?.postMessage({ type: 'api:sse:end', streamId, error: messageText });
          }
        })
        .finally(() => {
          entry.sseStreams.delete(streamId);
        });

      return {
        id,
        type,
        success: true,
        data: {
          status: 200,
          headers: start.headers,
          streamId,
        },
      };
    } catch (error) {
      entry.sseStreams.delete(streamId);
      const messageText = error instanceof Error ? error.message : String(error);
      return {
        id,
        type,
        success: true,
        data: { status: 502, headers: { 'content-type': 'application/json' }, streamId: null, error: messageText },
      };
    }
  }

  private async _stopSseProxy(message: BridgeRequest, entry: EditorPanelState): Promise<BridgeResponse> {
    const { id, type, payload } = message;
    const { streamId } = (payload || {}) as { streamId?: string };
    if (typeof streamId === 'string' && streamId.length > 0) {
      const controller = entry.sseStreams.get(streamId);
      if (controller) {
        controller.abort();
        entry.sseStreams.delete(streamId);
      }
    }
    return { id, type, success: true, data: { stopped: true } };
  }

  private _getHtmlForWebview(
    webview: vscode.Webview,
    sessionId: string | null,
    initialComposer?: 'parallel',
    directory?: string,
    panelType: 'chat' | 'settings' = 'chat',
    initialDraft?: VSCodeSessionDraft,
    editorDraftId?: string,
  ) {
    const workspaceFolder = normalizeWindowsDriveLetter(
      directory ?? (vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || '')
    );
    const workspaceFolders = resolveWorkspaceFolders(vscode.workspace.workspaceFolders ?? []);
    const initialStatus = this._cachedStatus;
    const cliAvailable = this._openCodeManager?.isCliAvailable() ?? false;

    return getWebviewHtml({
      webview,
      extensionUri: this._extensionUri,
      workspaceFolder,
      workspaceFolders,
      initialStatus,
      cliAvailable,
      initialSessionId: sessionId ?? undefined,
      initialComposer,
      initialDraft,
      editorDraftId,
      viewMode: 'editor',
      panelType,
      extensionVersion: String(this._context.extension?.packageJSON?.version || ''),
      devServerUrl: this._webviewDevServerUrl,
    });
  }
}
