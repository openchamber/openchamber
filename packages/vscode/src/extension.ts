import * as vscode from 'vscode';
import type { VSCodeDevicePreferences } from '../../ui/src/lib/vscodeDevicePreferences';
import { ChatViewProvider } from './ChatViewProvider';
import { SessionEditorPanelProvider } from './SessionEditorPanelProvider';
import { createOpenCodeManager, type OpenCodeManager } from './opencode';
import { readMachineSetting } from './machine-settings';
import { configureClaudeLoginMachine } from './claudeLogin';
import { configureOpenCodeCredentials, openCodeCredentialSource } from './opencodeAuth';
import { formatOpenCodeStatusProbes, runOpenCodeStatusProbes } from './opencodeStatusProbes';
import { guardProjectStartCommandSource, openCodeTrust } from './opencodeTrust';
import { configureProjectStartCommandSource, openCodeProjectStartCommandSource } from '../../web/server/lib/opencode/project-start-command.js';
import { startGlobalEventWatcher, stopGlobalEventWatcher, setChatViewProvider } from './sessionActivityWatcher';
import { pathsEqualWithNormalizedDriveLetter } from './pathUtils';
import { resolveWorkspaceFolders } from './workspaceResolver';
import { selectNewSessionWorkspace } from './selectNewSessionWorkspace';
import { InlineCommentThreads, SIDEBAR_SURFACE_ID } from './InlineCommentThreads';
import { registerAddLineCommentCommand } from './lineCommentCommand';
import { applyConnectAttemptTimeout } from './networkDefaults';
import { disposeOutputChannel, getOutputChannel } from './outputChannel';
import { stopGitProcesses } from './bridge-git-process-runtime';
import { registerGenerateCommitMessageCommand } from './scmCommitMessage';
import { createSessionNotifier } from './sessionNotifications';
import { newSessionTabArgsSchema, openSessionInEditorArgsSchema } from './bridge-vscode-policy';
import { vscodeSettingsNavigationSchema, type VSCodeSettingsNavigation } from '../../ui/src/lib/settings/vscodeNavigation';

let chatViewProvider: ChatViewProvider | undefined;

function readDraftSnapshot(snapshot: unknown): Array<{ id: string; text: string }> | null {
  if (typeof snapshot !== 'object' || snapshot === null || !('drafts' in snapshot) || !Array.isArray(snapshot.drafts)) return null;
  const drafts: Array<{ id: string; text: string }> = [];
  for (const entry of snapshot.drafts) {
    if (typeof entry !== 'object' || entry === null || !('id' in entry) || typeof entry.id !== 'string') continue;
    const text = 'text' in entry && typeof entry.text === 'string' ? entry.text : '';
    drafts.push({ id: entry.id, text });
  }
  return drafts;
}
let sessionEditorProvider: SessionEditorPanelProvider | undefined;
let openCodeManager: OpenCodeManager | undefined;
let outputChannel: vscode.OutputChannel | undefined;

let activeSessionId: string | null = null;
let activeSessionTitle: string | null = null;

const t = vscode.l10n.t;

const SETTINGS_KEY = 'openchamber.settings';
const CHAT_VIEW_BOOTSTRAP_DELAY_MS = 80;

const waitForChatViewBootstrap = () => new Promise<void>((resolve) => setTimeout(resolve, CHAT_VIEW_BOOTSTRAP_DELAY_MS));

const formatIso = (value: number | null | undefined) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '(none)';
  try {
    return new Date(value).toISOString();
  } catch {
    return String(value);
  }
};

const formatDurationMs = (value: number | null | undefined) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '(none)';
  const seconds = Math.round(value / 100) / 10;
  return `${seconds}s`;
};

export async function activate(context: vscode.ExtensionContext) {
  applyConnectAttemptTimeout();
  outputChannel = getOutputChannel();

  let moveToRightSidebarScheduled = false;

  const isCursorLikeHost = () => /\bcursor\b/i.test(vscode.env.appName);

  const findMoveToRightSidebarCommandId = async (): Promise<string | null> => {
    const commands = await vscode.commands.getCommands(true);

    const preferred = [
      'workbench.action.moveViewToSecondarySideBar',
      'workbench.action.moveViewToSecondarySidebar',
      'workbench.action.moveFocusedViewToSecondarySideBar',
      'workbench.action.moveFocusedViewToSecondarySidebar',

      'workbench.action.moveViewToAuxiliaryBar',
      'workbench.action.moveFocusedViewToAuxiliaryBar',
    ];

    for (const commandId of preferred) {
      if (commands.includes(commandId)) return commandId;
    }

    const fuzzy = commands.find((commandId) => {
      const id = commandId.toLowerCase();
      const looksLikeMoveView = id.includes('workbench.action') && id.includes('move') && id.includes('view');
      if (!looksLikeMoveView) return false;

      return (id.includes('secondary') && id.includes('side') && id.includes('bar')) || (id.includes('auxiliary') && id.includes('bar'));
    });

    return fuzzy || null;
  };

  const attemptMoveChatToRightSidebar = async (): Promise<'moved' | 'unsupported' | 'failed'> => {
    const moveCommandId = await findMoveToRightSidebarCommandId();
    if (!moveCommandId) return 'unsupported';

    try {
      await vscode.commands.executeCommand('openchamber.chatView.focus');
      await vscode.commands.executeCommand(moveCommandId);
      return 'moved';
    } catch (error) {
      outputChannel?.appendLine(
        `[OpenChamber] Failed moving chat view to right sidebar (command=${moveCommandId}): ${error instanceof Error ? error.message : String(error)}`
      );
      return 'failed';
    }
  };

  const maybeMoveChatToRightSidebarOnStartup = async () => {
    if (isCursorLikeHost()) return;

    const attempted = context.globalState.get<boolean>('openchamber.sidebarAutoMoveAttempted') || false;
    if (attempted) return;
    await context.globalState.update('openchamber.sidebarAutoMoveAttempted', true);

    if (moveToRightSidebarScheduled) return;
    moveToRightSidebarScheduled = true;

    setTimeout(() => {
      void (async () => {
        try {
          await attemptMoveChatToRightSidebar();
        } finally {
          moveToRightSidebarScheduled = false;
        }
      })();
    }, 800);
  };


  const config = vscode.workspace.getConfiguration('openchamber');
  const sessionTabs = config.get<boolean>('openSessionsInEditorTabs') === true;
  const legacyApiUrl = readMachineSetting('apiUrl');
  if (readMachineSetting('useSharedOpenCodeService') !== true && /^https?:\/\/localhost:4768\d\/?$/.test(legacyApiUrl.trim())) {
    await config.update('apiUrl', '', vscode.ConfigurationTarget.Global);
  }

  openCodeManager = createOpenCodeManager(context);
  configureOpenCodeCredentials(openCodeCredentialSource(openCodeManager));
  const manager = openCodeManager;
  configureClaudeLoginMachine(() => manager.getApiUrl());
  configureProjectStartCommandSource(guardProjectStartCommandSource(openCodeProjectStartCommandSource({
    buildOpenCodeUrl: () => {
      const apiUrl = manager.getApiUrl();
      if (!apiUrl) throw new Error('OpenCode API URL is not available');
      return apiUrl;
    },
    getOpenCodeAuthHeaders: () => manager.getOpenCodeAuthHeaders(),
  }), openCodeTrust));

  chatViewProvider = new ChatViewProvider(context, context.extensionUri, openCodeManager, sessionTabs);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(
      ChatViewProvider.viewType,
      chatViewProvider,
      { webviewOptions: { retainContextWhenHidden: true } }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.openSidebar', async () => {
      try {
        await vscode.commands.executeCommand('workbench.view.extension.openchamber');
      } catch (e) {
        outputChannel?.appendLine(`[OpenChamber] workbench.view.extension.openchamber failed: ${e}`);
      }

      try {
        await vscode.commands.executeCommand('openchamber.chatView.focus');
      } catch (e) {
        outputChannel?.appendLine(`[OpenChamber] openchamber.chatView.focus failed: ${e}`);
        vscode.window.showErrorMessage(t('OpenChamber: Failed to open sidebar - {0}', String(e)));
        return false;
      }

      if (!chatViewProvider?.hasResolvedView()) {
        outputChannel?.appendLine('[OpenChamber] Chat sidebar focus completed before the webview was resolved');
        vscode.window.showWarningMessage(t('OpenChamber: Chat sidebar is not ready'));
        return false;
      }

      return true;
    })
  );

  const revealChatViewForPayload = async () => {
    const opened = await vscode.commands.executeCommand<boolean>('openchamber.openSidebar');
    if (!opened) {
      return false;
    }

    await waitForChatViewBootstrap();
    if (!chatViewProvider?.hasResolvedView()) {
      outputChannel?.appendLine('[OpenChamber] Chat sidebar webview was disposed before payload delivery');
      vscode.window.showWarningMessage(t('OpenChamber: Chat sidebar is not ready'));
      return false;
    }

    return true;
  };

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.focusChat', async () => {
      if (sessionTabs) {
        await sessionEditorProvider?.focusChatInput();
        return;
      }
      if (!(await revealChatViewForPayload())) {
        return;
      }
      chatViewProvider?.focusChatInput();
    })
  );

  void maybeMoveChatToRightSidebarOnStartup();

  sessionEditorProvider = new SessionEditorPanelProvider(context, context.extensionUri, openCodeManager, sessionTabs);
  context.subscriptions.push(sessionEditorProvider.registerSessionTabs());

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.internal.settingsSynced', (settings: unknown) => {
      chatViewProvider?.notifySettingsSynced(settings);
      sessionEditorProvider?.notifySettingsSynced(settings);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.internal.devicePreferencesSynced', (changes: VSCodeDevicePreferences) => {
      chatViewProvider?.notifyDevicePreferencesSynced(changes);
      sessionEditorProvider?.notifyDevicePreferencesSynced(changes);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.internal.permissionAutoAcceptSynced', (snapshot: unknown) => {
      chatViewProvider?.notifyPermissionAutoAcceptSynced(snapshot);
      sessionEditorProvider?.notifyPermissionAutoAcceptSynced(snapshot);
    })
  );

  const openSession = async (sessionId: string, messageId?: string) => {
    if (sessionTabs) {
      await sessionEditorProvider?.createOrShow(sessionId, undefined, messageId ? { messageId } : undefined);
      return;
    }
    if (await revealChatViewForPayload()) chatViewProvider?.openSession(sessionId, messageId);
  };
  const showSessionNotification = createSessionNotifier({
    isChatAttended: () => vscode.window.state.focused
      && Boolean((!sessionTabs && chatViewProvider?.isVisible()) || sessionEditorProvider?.hasVisiblePanel()),
    show: (message, ...actions) => vscode.window.showInformationMessage(message, ...actions),
    openSession,
    openSessionLabel: t('Open Session'),
  });

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.internal.showNotification', showSessionNotification),
    vscode.commands.registerCommand('openchamber.internal.openSession', (sessionId: unknown) => typeof sessionId === 'string' && sessionId ? openSession(sessionId) : undefined),
  );

  context.subscriptions.push(
    vscode.window.onDidChangeWindowState(() => {
      chatViewProvider?.notifyViewerStateChanged();
      sessionEditorProvider?.notifyViewerStateChanged();
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.openAgentManager', async () => {
      const workspace = await selectNewSessionWorkspace(openCodeManager);
      if (!workspace) {
        return;
      }
      await sessionEditorProvider?.createOrShowParallelDraft(workspace.directory);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.setActiveSession', (sessionId: unknown, title?: unknown) => {
      if (typeof sessionId === 'string' && sessionId.trim().length > 0) {
        activeSessionId = sessionId.trim();
        activeSessionTitle = typeof title === 'string' && title.trim().length > 0 ? title.trim() : null;
        return;
      }

      activeSessionId = null;
      activeSessionTitle = null;
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.openActiveSessionInEditor', () => {
      if (!activeSessionId) {
        vscode.window.showInformationMessage(t('OpenChamber: No active session'));
        return;
      }
      return sessionEditorProvider?.createOrShow(activeSessionId, activeSessionTitle ?? undefined);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.openSessionInEditor', (...args: unknown[]) => {
      const parsed = openSessionInEditorArgsSchema.safeParse(args);
      if (!parsed.success) return;
      const [sessionId, title, overview] = parsed.data;
      return sessionEditorProvider?.createOrShow(sessionId, title ?? undefined, overview);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.openNewSessionInEditor', async () => {
      const workspace = await selectNewSessionWorkspace(openCodeManager);
      if (!workspace) {
        return;
      }
      await sessionEditorProvider?.createOrShowNewSession(workspace.directory);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.openCurrentOrNewSessionInEditor', async () => {
      if (activeSessionId) {
        await sessionEditorProvider?.createOrShow(activeSessionId, activeSessionTitle ?? undefined);
        return;
      }
      const workspace = await selectNewSessionWorkspace(openCodeManager);
      if (!workspace) {
        return;
      }
      await sessionEditorProvider?.createOrShowNewSession(workspace.directory);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.restartApi', async () => {
      try {
        if (chatViewProvider?.reloadOpenCode()) {
          return;
        }
        if (!await openCodeManager?.restart()) {
          vscode.window.showErrorMessage(t('OpenChamber: OpenCode is not ready'));
          return;
        }
        vscode.window.showInformationMessage(t('OpenChamber: API connection restarted'));
      } catch (e) {
        vscode.window.showErrorMessage(t('OpenChamber: Failed to restart API - {0}', String(e)));
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.addToContext', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage(t('OpenChamber [Add to Context]: No active editor'));
        return;
      }

      const selection = editor.selection;
      const selectedText = editor.document.getText(selection);

      if (!selectedText) {
        vscode.window.showWarningMessage(t('OpenChamber [Add to Context]: No text selected'));
        return;
      }

      const filePath = vscode.workspace.asRelativePath(editor.document.uri, false);
      const startLine = selection.start.line + 1;
      const endLine = selection.end.line + 1;
      const lineRange = startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`;

      const filename = `${filePath}:${lineRange}`;
      const contextSelection = {
        filePath: editor.document.uri.fsPath,
        filename,
        text: selectedText,
      };

      if (!(await sessionEditorProvider?.addContextSelectionToActivePanel(contextSelection))) {
        if (!(await revealChatViewForPayload())) {
          return;
        }
        chatViewProvider?.addContextSelection(contextSelection);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.attachExplorerToChat', async (resource?: vscode.Uri, resources?: vscode.Uri[]) => {
      const uriCandidates: vscode.Uri[] = [];
      if (Array.isArray(resources)) {
        uriCandidates.push(...resources.filter((entry): entry is vscode.Uri => entry instanceof vscode.Uri));
      }
      if (resource instanceof vscode.Uri) {
        uriCandidates.push(resource);
      }
      if (uriCandidates.length === 0) {
        const activeEditorUri = vscode.window.activeTextEditor?.document.uri;
        if (activeEditorUri) {
          uriCandidates.push(activeEditorUri);
        }
      }

      const uniqueUris = Array.from(new Map(uriCandidates.map((uri) => [uri.toString(), uri])).values());
      const attachedFiles: Array<{ filePath: string; fileName: string; fileSize: number | null }> = [];
      const skippedEntries: string[] = [];

      for (const uri of uniqueUris) {
        if (uri.scheme !== 'file') {
          skippedEntries.push(uri.toString());
          continue;
        }

        try {
          const stat = await vscode.workspace.fs.stat(uri);
          if ((stat.type & vscode.FileType.Directory) !== 0) {
            skippedEntries.push(vscode.workspace.asRelativePath(uri, false));
            continue;
          }
        } catch {
          skippedEntries.push(vscode.workspace.asRelativePath(uri, false));
          continue;
        }

        const filePath = uri.fsPath.trim();
        const fileName = uri.fsPath.replace(/\\/g, '/').split('/').pop() || vscode.workspace.asRelativePath(uri, false).replace(/\\/g, '/').trim();
        if (!filePath || !fileName) {
          skippedEntries.push(uri.fsPath || uri.toString());
          continue;
        }
        let fileSize: number | null = null;
        try {
          const stat = await vscode.workspace.fs.stat(uri);
          fileSize = stat.size;
        } catch {
          fileSize = null;
        }
        attachedFiles.push({ filePath, fileName, fileSize });
      }

      if (attachedFiles.length === 0) {
        vscode.window.showWarningMessage(t('OpenChamber: No file selected to mention'));
        return;
      }

      if (!(await sessionEditorProvider?.addFileAttachmentsToActivePanel(attachedFiles))) {
        if (!(await revealChatViewForPayload())) {
          return;
        }
        chatViewProvider?.addFileAttachments(attachedFiles);
      }

      if (skippedEntries.length > 0) {
        vscode.window.showInformationMessage(t('OpenChamber: Some selected entries were skipped (folders or unsupported resources)'));
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.explain', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage(t('OpenChamber [Explain]: No active editor'));
        return;
      }

      const selection = editor.selection;
      const selectedText = editor.document.getText(selection);
      const filePath = vscode.workspace.asRelativePath(editor.document.uri);
      const languageId = editor.document.languageId;

      let prompt: string;

      if (selectedText) {
        const startLine = selection.start.line + 1;
        const endLine = selection.end.line + 1;
        const lineRange = startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`;
        prompt = `${t('Explain the following Code / Text:')}\n\n${filePath}:${lineRange}\n\`\`\`${languageId}\n${selectedText}\n\`\`\``;
      } else {
        prompt = `${t('Explain the following Code / Text:')}\n\n${filePath}`;
      }

      if (!(await sessionEditorProvider?.createSessionWithPromptInActivePanel(prompt))) {
        if (!(await revealChatViewForPayload())) {
          return;
        }
        chatViewProvider?.createNewSessionWithPrompt(prompt);
      }
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.improveCode', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage(t('OpenChamber [Improve Code]: No active editor'));
        return;
      }

      const selection = editor.selection;
      const selectedText = editor.document.getText(selection);

      if (!selectedText) {
        vscode.window.showWarningMessage(t('OpenChamber [Improve Code]: No text selected'));
        return;
      }

      const filePath = vscode.workspace.asRelativePath(editor.document.uri);
      const languageId = editor.document.languageId;
      const startLine = selection.start.line + 1;
      const endLine = selection.end.line + 1;
      const lineRange = startLine === endLine ? `${startLine}` : `${startLine}-${endLine}`;

      const prompt = `${t('Improve the following Code:')}\n\n${filePath}:${lineRange}\n\`\`\`${languageId}\n${selectedText}\n\`\`\``;

      if (!(await sessionEditorProvider?.createSessionWithPromptInActivePanel(prompt))) {
        if (!(await revealChatViewForPayload())) {
          return;
        }
        chatViewProvider?.createNewSessionWithPrompt(prompt);
      }
    })
  );

  const inlineCommentThreads = new InlineCommentThreads({
    submitDraft: async (payload) => {
      const panelId = await sessionEditorProvider?.addLineCommentToActivePanel(payload);
      if (panelId) {
        return panelId;
      }
      if (!(await revealChatViewForPayload())) {
        return null;
      }
      if (!chatViewProvider) {
        vscode.window.showWarningMessage(t('OpenChamber: Chat sidebar is not ready'));
        return null;
      }
      chatViewProvider.addLineComment(payload);
      return SIDEBAR_SURFACE_ID;
    },
    removeDraft: (draftId) => {
      sessionEditorProvider?.removeLineComment(draftId);
      chatViewProvider?.removeLineComment(draftId);
    },
    reportUndelivered: () => {
      vscode.window.showWarningMessage(t('OpenChamber [Add Comment]: The comment never reached the chat and was discarded'));
    },
    avatar: vscode.Uri.joinPath(context.extensionUri, 'assets', 'app-icon.png'),
    strings: {
      threadLabel: ({ startLine, endLine }) => (startLine === endLine
        ? t('Comment on line {0}', String(startLine))
        : t('Comment on lines {0}-{1}', String(startLine), String(endLine))),
      author: t('OpenChamber'),
      notSent: t('Not sent yet'),
    },
  });
  context.subscriptions.push(inlineCommentThreads);

  context.subscriptions.push(registerAddLineCommentCommand(inlineCommentThreads));

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.submitLineComment', async (reply: vscode.CommentReply) => {
      await inlineCommentThreads.submitReply(reply);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.removeLineComment', (thread: vscode.CommentThread) => {
      inlineCommentThreads.removeThread(thread);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.internal.inlineCommentsSync', (message: { snapshot: unknown; surfaceId: string }) => {
      const drafts = readDraftSnapshot(message.snapshot);
      if (!drafts || !message.surfaceId) return;
      inlineCommentThreads.reconcile(message.surfaceId, drafts);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.newSession', async (directory?: unknown) => {
      const workspace = await selectNewSessionWorkspace(openCodeManager, typeof directory === 'string' ? directory : undefined);
      if (!workspace) {
        return;
      }
      if (sessionTabs) {
        await sessionEditorProvider?.createOrShowNewSession(workspace.directory);
      } else {
        chatViewProvider?.createNewSession(workspace);
      }
    }),
    vscode.commands.registerCommand('openchamber.newSessionTab', async (...args: unknown[]) => {
      if (!sessionTabs) return;
      const [draft] = newSessionTabArgsSchema.parse(args);
      const workspace = await selectNewSessionWorkspace(openCodeManager, draft.directory);
      if (workspace) await sessionEditorProvider?.createOrShowNewSession(workspace.directory, draft);
    })
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeWorkspaceFolders(() => {
      chatViewProvider?.syncWorkspaceFolders(resolveWorkspaceFolders(vscode.workspace.workspaceFolders ?? []));
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.showSettings', (input?: VSCodeSettingsNavigation | null) => {
      const navigation = input === undefined || input === null ? undefined : vscodeSettingsNavigationSchema.parse(input);
      sessionEditorProvider?.showSettings(navigation);
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.closeSettings', () => sessionEditorProvider?.closeSettings()),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('openchamber.showOpenCodeStatus', async () => {
      const configuredApiUrl = readMachineSetting('apiUrl').trim();

      const extensionVersion = String(context.extension?.packageJSON?.version || '');
      const workspaceFolders = (vscode.workspace.workspaceFolders || []).map((folder) => folder.uri.fsPath);
      const primaryWorkspace = workspaceFolders[0] || '';

      const debug = openCodeManager?.getDebugInfo();
      const resolvedApiUrl = openCodeManager?.getApiUrl();
      const workingDirectory = openCodeManager?.getWorkingDirectory() ?? '';
      const workingDirectoryMatchesWorkspace = Boolean(
        primaryWorkspace && pathsEqualWithNormalizedDriveLetter(workingDirectory, primaryWorkspace)
      );
      let resolvedApiPath = '';
      if (resolvedApiUrl) {
        try {
          resolvedApiPath = new URL(resolvedApiUrl).pathname || '/';
        } catch {
          resolvedApiPath = '(invalid url)';
        }
      }

      const probes = await runOpenCodeStatusProbes({
        resolvedApiUrl,
        workingDirectory: primaryWorkspace ? workingDirectory : '',
        authHeaders: openCodeManager?.getOpenCodeAuthHeaders() || {},
        trust: openCodeTrust,
      });

      const storedSettings = context.globalState.get<Record<string, unknown>>(SETTINGS_KEY) || {};
      const settingsKeys = Object.keys(storedSettings).filter((key) => key !== 'lastDirectory');

      const lines = [
        `Time: ${new Date().toISOString()}`,
        `OpenChamber version: ${extensionVersion || '(unknown)'}`,
        `OpenCode Version: ${debug?.version ?? '(unknown)'}`,
        `VS Code version: ${vscode.version}`,
        `Platform: ${process.platform} ${process.arch}`,
        `Workspace folders: ${workspaceFolders.length}${workspaceFolders.length ? ` (${workspaceFolders.join(', ')})` : ''}`,
        `Status: ${openCodeManager?.getStatus() ?? 'unknown'}`,
        `Working directory: ${workingDirectory}`,
        `Working dir matches workspace: ${workingDirectoryMatchesWorkspace ? 'yes' : 'no'}`,
        `API URL (configured): ${configuredApiUrl || '(none)'}`,
        `OpenCode binary (configured): ${readMachineSetting('opencodeBinary').trim() || '(none)'}`,
        `API URL (resolved): ${openCodeManager?.getApiUrl() ?? '(none)'}`,
        `API URL path: ${resolvedApiPath || '(none)'}`,
        debug
          ? `OpenCode server URL: ${debug.serverUrl ?? '(none)'}`
          : `OpenCode server URL: (unknown)`,
        debug
          ? `OpenCode mode: ${debug.mode} (starts=${debug.startCount}, restarts=${debug.restartCount})`
          : `OpenCode mode: (unknown)`,
        debug
          ? `Secure OpenCode connection: ${debug.secureConnection ? 'true' : 'false'}`
          : `Secure OpenCode connection: (unknown)`,
        debug
          ? `OpenCode auth source: ${debug.authSource ?? '(none)'}`
          : `OpenCode auth source: (unknown)`,
        debug
          ? `OpenCode CLI path: ${debug.cliPath || '(not found)'}`
          : `OpenCode CLI path: (unknown)`,
        debug
          ? `OpenCode detected port: ${debug.detectedPort ?? '(none)'}`
          : `OpenCode detected port: (unknown)`,
        debug
          ? `OpenCode API prefix: ${debug.apiPrefixDetected ? (debug.apiPrefix || '(root)') : '(unknown)'}`
          : `OpenCode API prefix: (unknown)`,
        debug
          ? `Last start: ${formatIso(debug.lastStartAt)}`
          : `Last start: (unknown)`,
        debug
          ? `Last ready: ${debug.lastReadyElapsedMs !== null ? `${debug.lastReadyElapsedMs}ms` : '(unknown)'}`
          : `Last ready: (unknown)`,
        debug
          ? `Ready attempts: ${debug.lastReadyAttempts ?? '(unknown)'}`
          : `Ready attempts: (unknown)`,
        debug
          ? `Start attempts: ${debug.lastStartAttempts ?? '(unknown)'}`
          : `Start attempts: (unknown)`,
        debug
          ? `Last connected: ${formatIso(debug.lastConnectedAt)}`
          : `Last connected: (unknown)`,
        debug && debug.lastConnectedAt ? `Connected for: ${formatDurationMs(Date.now() - debug.lastConnectedAt)}` : `Connected for: (n/a)`,
        debug && debug.lastExitCode !== null ? `Last exit code: ${debug.lastExitCode}` : `Last exit code: (none)`,
        debug?.lastError ? `Last error: ${debug.lastError}` : `Last error: (none)`,
        `Settings keys (stored): ${settingsKeys.length ? settingsKeys.join(', ') : '(none)'}`,
        probes.length ? '' : '',
        ...formatOpenCodeStatusProbes(probes),
        '',
      ];

      outputChannel?.appendLine(lines.join('\n'));
      outputChannel?.show(true);
    })
  );

  context.subscriptions.push(
    vscode.window.onDidChangeActiveColorTheme((theme) => {
      chatViewProvider?.updateTheme(theme.kind);
      sessionEditorProvider?.updateTheme(theme.kind);
    })
  );

  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (
        event.affectsConfiguration('workbench.colorTheme') ||
        event.affectsConfiguration('workbench.preferredLightColorTheme') ||
        event.affectsConfiguration('workbench.preferredDarkColorTheme')
      ) {
        chatViewProvider?.updateTheme(vscode.window.activeColorTheme.kind);
        sessionEditorProvider?.updateTheme(vscode.window.activeColorTheme.kind);
      }
    })
  );

  context.subscriptions.push(
    openCodeManager.onStatusChange((status, error) => {
      chatViewProvider?.updateConnectionStatus(status, error);
      sessionEditorProvider?.updateConnectionStatus(status, error);

      if (status === 'connected' && chatViewProvider && openCodeManager) {
        setChatViewProvider(chatViewProvider);
        void startGlobalEventWatcher(openCodeManager, chatViewProvider);
      } else if (status === 'disconnected' || status === 'error') {
        stopGlobalEventWatcher();
      }
    })
  );

  registerGenerateCommitMessageCommand(context, openCodeManager, async (directory) => {
    if (await revealChatViewForPayload()) chatViewProvider?.reviewOpenCodeTrust(directory);
  });

  void openCodeManager.start();
}

export async function deactivate() {
  stopGlobalEventWatcher();
  await Promise.all([openCodeManager?.stop(), stopGitProcesses()]);
  openCodeManager = undefined;
  chatViewProvider = undefined;
  sessionEditorProvider = undefined;
  disposeOutputChannel();
  outputChannel = undefined;
}
