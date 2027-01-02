// Every field PUT /api/config/settings takes: saved, sent wrong, cleared, saved for one kind of client, and read
// back after a restart. The search of parity/prepare.ts keeps a request only when it reaches new code of the old
// server, so a field that shares its code with others can be missing there. This list names them all.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import type { Json } from '../../model.ts';
import type { Ask, Scene, Step } from '../play.ts';

const SETTINGS = '/api/config/settings';
const pid = (place: string) => `path_${Buffer.from(place, 'utf8').toString('base64url')}`;
const row = (place: string, more: Record<string, Json> = {}): Json => ({ id: pid(place), path: place, addedAt: 1700000000000, ...more });
const yes: Json[] = [true, false];
const no: Json[] = [false, true];
const text: Json[] = ['  plain words ', 'x'.repeat(5000)];
const model: Json[] = ['openai/gpt-5', ' stub/one '];
const some: Json[] = [['b', ' a ', 'b', '', 7, null], []];
const models: Json[] = [[{ providerID: 'openai', modelID: 'gpt-5' }, { providerID: 'openai', modelID: 'gpt-5' }, { providerID: '', modelID: 'x' }, 'no'], []];
const number: Json[] = [15, 0, 1, 99.6, -4, 100000];
const lists: Json[] = [{ openai: ['a', 'a', 1], ' ': ['b'], empty: [] }, {}];
const names = (...all: string[]): Json[] => [...all, ` ${all[0]} `, 'somethingElse'];

// The first value is never the one a new profile has.
export const fields: Record<string, Json[]> = {
  themeId: ['nord', ''], useSystemTheme: no, themeVariant: names('light', 'dark'), lightThemeId: ['day', ''], darkThemeId: ['night', ''], locale: names('uk', 'en', 'de'),
  lastDirectory: ['/p/other/', '~/x', ''], homeDirectory: ['/p/home/', '~', ''], opencodeBinary: ['', '  ', '~/none'], outboundProxyUrl: ['http://127.0.0.1:9', '', 'ftp://x', 'http://u:p@127.0.0.1:9/'],
  serverUpdateChannel: names('canary', 'stable'), securityScopedBookmarks: some, pinnedDirectories: [['/p/other/', '~/x', '', 3, '/p/other'], []],
  desktopLanAccessEnabled: yes, desktopKeepAwakeEnabled: yes, desktopMinimizeToTrayEnabled: yes, desktopUpdateChannel: names('canary', 'stable'), desktopMacMenuBarEnabled: no, desktopLinuxNativeFrame: yes,
  githubClientId: [' Iv1.abc ', ''], githubScopes: [' repo ', ''], gitlabClientId: [' gl ', ''],
  skillCatalogs: [[{ id: 'mine', label: 'Mine', source: 'owner/repo' }, { id: 'mine', label: 'Again', source: 'owner/repo' }, { id: '', label: 'x', source: 'y' }], []],
  defaultGitIdentityId: [' global ', ''], permissionAutoAccept: [{ sessions: { ses_a: true, ses_b: 'safety', ses_c: 'odd', ses_d: 1 }, revision: 3, more: 1 }, { sessions: [] }, {}],
  permissionDefaultMode: names('auto', 'safety', 'ask'), messageSearchEnabled: yes, agentControlToolEnabled: no, agentScheduleToolEnabled: no, agentWebToolEnabled: no,
  browserProvider: [' mine ', ' '], agentNotifyToolEnabled: no, agentRenderToolEnabled: no, agentUsageToolEnabled: no, agentTerminalToolEnabled: no, agentActionsToolEnabled: no, agentImageToolEnabled: no,
  agentImageModel: [' openai/image ', 'image', ''], agentSecretToolEnabled: no, agentMemoryToolEnabled: no, agentMemoryDreamingEnabled: yes, agentMemoryDreamingModel: ['openai/gpt-5', '', 'bare'],
  agentMemoryDreamingVariant: [' high ', ''], agentKnowledgeToolEnabled: no, agentWorkflowToolEnabled: no, agentWorkflowAutoApprove: yes, agentWorkflowAutoApproveLeads: yes, leadsAutoCompact: no,
  isolatedSpacesEnabled: yes, isolatedSpacesIdleStop: [{ enabled: true, hours: 7 }, { enabled: false, hours: 1 }, { enabled: true, hours: 0 }, { enabled: true, hours: 7, more: 1 }],
  isolatedSpacesSshHost: ['me@box', ' box ', '', '-oProxy=x'], openCodeUpdateToastDismissedVersion: [' 2.9.9 ', 'x'.repeat(300), ''], autoDeleteEnabled: yes, autoDeleteAfterDays: number,
  nodeIcon: names('docker', 'server', 'laptop', 'raspberry-pi'), autoIncludesLocal: no, nodeProjectsRoot: [' /p/work ', '', 'x'.repeat(4097)], machinePreviewDomain: [' box.example.invalid ', '', 'x'.repeat(513)],
  sessionRetentionOnlyArchived: yes, sessionRetentionIncludeInWork: yes, sessionRetentionAction: names('delete', 'archive'), mergedWorktreeCleanupEnabled: yes, worktreeArchiveOnDoneEnabled: yes,
  terminalShell: names('zsh', 'BASH', 'fish', 'pwsh', 'default'), terminalLoginShells: [[' ZSH ', 'bash', 'zsh', 'odd', 1], []], openInAppId: [' cursor ', ''],
  dictationEnabled: yes, dictationAutoSend: yes, sttProvider: names('opencode', 'local', 'openai-compatible', 'server', 'browser', 'wasm'), sttOpencodeModel: text, sttServerUrl: ['http://127.0.0.1:9/v1', ''],
  sttEndpointPath: [' /v1/x ', ''], sttKeyProvider: text, sttModel: text, sttLocalModel: text, sttLanguage: [' uk ', 'x'.repeat(65)], sttPrompt: text, sttCorrectTranscript: yes,
  tunnelProvider: [' Cloudflare ', 'ngrok', ''], tunnelMode: names('managed-remote', 'managed-local', 'quick'), tunnelHttpsPort: number, tunnelBootstrapTtlMs: [null, 60000, 1, 99999999999], tunnelSessionTtlMs: [60000, 1, 99999999999],
  managedLocalTunnelConfigPath: ['~/tunnel.yml', ' ', null], managedRemoteTunnelHostname: [' HTTPS://App.Example.invalid/x ', ''], managedRemoteTunnelSelectedPresetId: [' one ', ''],
  managedRemoteTunnelPresets: [[{ id: 'one', name: 'One', hostname: 'one.example.invalid' }, { id: 'one', name: 'Again', hostname: 'x.invalid' }, { id: 'two' }], []],
  sidebarProjectDisplayMode: names('single', 'all'), sidebarViewMode: names('timeline', 'projects'), sidebarListSessionGrouping: names('time', 'project'), sidebarGrouping: names('time', 'project'),
  sidebarKeepWorkInPlace: yes, sidebarKeepPinnedInPlace: yes, sidebarSplitByComputer: yes, sessionWorkIncludesPinned: yes, sidebarSessionBatchSize: number, sidebarProjectSortOrder: names('a-z', 'z-a', 'date-added', 'recent', 'manual'),
  sidebarShowChatsSection: no, sidebarShowWorkSection: no, sidebarShowPinnedSection: no, sidebarDetailedZoneRows: yes, sidebarShowSubagentSessions: yes, sidebarShowOtherMachines: no, sidebarGroupWorktreeSessions: yes, sidebarWorktreeNameByBranch: yes,
  sidebarSections: [[{ kind: 'builtin', id: 'work' }, { kind: 'custom', id: 'mine', name: ' Mine ', grouping: 'odd', filter: {} }, { kind: 'custom', id: 'work', name: 'x' }, 7], []], sidebarPinLists: [[{ id: 'mine', name: ' Mine ' }, { id: 'pinned', name: 'x' }], []],
  sidebarHiddenSections: [['work', 'work', '', 1], []], sidebarPageOrder: some, sidebarHiddenPages: some, workStatusSectionOrder: some, workStatusSectionOrderExplicit: yes, workStatusPanelEnabled: no, workStatusHiddenSections: some, workStatusHiddenSectionsExplicit: yes,
  showReasoningTraces: no, collapsibleThinkingBlocks: no, expandReasoningWhileStreaming: yes, showTextJustificationActivity: yes, chatRenderMode: names('live', 'sorted'), activityRenderMode: names('summary', 'collapsed', 'text', 'grouped'),
  mermaidRenderingMode: names('ascii', 'svg'), userMessageRenderingMode: names('plain', 'markdown'), collapsibleUserMessages: no, stickyUserHeader: no, promptNavigatorEnabled: no, chatWidth: names('full', 'wider', 'default'), wideChatLayoutEnabled: yes,
  showSplitAssistantMessageActions: yes, showToolFileIcons: no, mcpSwitchRuntimeOnly: yes, codeBlockLineWrap: yes, tableCellWrap: yes, copyMessagesAsPlainText: yes, imageExportTarget: names('both', 'file', 'clipboard'),
  selectionApprovalText: text, selectionQuickReplies: [[{ icon: 'bug', prompt: 'Why?' }, { icon: 'odd', prompt: 'x' }], [{ icon: 'odd' }], []], keepEarlierReplies: yes, keepStepNotes: yes, expandAllSteps: yes, showTurnChangedFiles: no,
  toolJsonViewMode: names('raw', 'summary', 'formatted'), timeFormatPreference: names('24h', '12h', 'auto'), weekStartPreference: names('monday', 'sunday', 'auto'), messageStreamTransport: names('sse', 'ws', 'auto'),
  diffLayoutPreference: names('inline', 'side-by-side', 'dynamic'), diffWrapLines: yes, diffHideWhitespace: yes, referencePreviewNewestFirst: yes, referencePreviewCollapseDescription: yes, gitChangesViewMode: names('flat', 'tree'), gitChangesViewModeExplicit: no,
  gitmojiEnabled: yes, defaultFileViewerPreview: yes, directoryShowHidden: no, filesViewShowGitignored: yes, fileEditorKeymap: names('vim', 'default'), fileEditorVimMappings: ['nmap x y', 'x'.repeat(10001), ''], autoSaveEnabled: yes, fileEditorWrapLines: no,
  fileEditorLineBlame: yes, confirmFileTreeMove: no, fileTreeSide: names('right', 'left'), layoutAnimations: no, sidebarEdgePeekEnabled: no, openLinksInBrowserPanel: yes, liveBrowserTabLimit: number, agentBrowserSharesLogins: yes, openTrackerLinksOnBoard: yes,
  terminalCloseOnExit: no, terminalOpenOnProjectAction: no, autoCreateWorktree: yes, sessionTabsEnabled: yes, sessionTabsPerWorkspace: yes, allowPromptingSubagentSessions: yes, inputSpellcheckEnabled: no, enterToSend: no, enterToSendConfigured: yes, mobileReturnKeySends: yes,
  largeTextPasteBehavior: names('inline', 'ask', 'attach', 'inline-double-paste'), documentAttachBehavior: names('convert', 'ask', 'save'), attachmentSaveMode: names('all', 'pasted-images', 'none'), savePastedImagesAsFiles: yes, saveAllAttachmentsAsFiles: yes,
  snippetPickerEnabled: no, keepModelOnAgentSwitch: yes, followUpBehavior: names('steer', 'queue', 'immediate'), queueModeEnabled: no, inputHistoryScope: names('project', 'global', 'session'), inputHistoryLimit: [50, 100, 250, 500, 0, 1, 1000],
  draftStarters: [[{ type: 'skill', name: ' one ' }, { type: 'skill', name: 'one' }, { type: 'odd', name: 'x' }, null], []], draftStartersVisible: no, draftStartersCraftGoalAdded: yes, draftStartersScheduleTaskAdded: yes,
  fontSize: number, chatFontSize: number, chatLineHeight: number, terminalFontSize: number, editorFontSize: number, uiFont: ['inter', ''], monoFont: ['hack', ''], customUiFont: ['x'.repeat(101), ''], customMonoFont: ['x'.repeat(101), ''],
  uiFontWeight: names('strong', 'balanced', 'regular'), padding: number, cornerRadius: number, shortcutOverrides: [{ open_settings: 'mod+k', ' b ': ' x ', bad: 1 }, {}],
  defaultModel: model, defaultVariant: text, defaultAgent: text, chatsDefaultModel: model, chatsDefaultVariant: text, chatsDefaultAgent: text, smallModelUseDefault: no, smallModelOverride: model, smallModelVariant: text, walkthroughModelOverride: model, walkthroughModelVariant: text,
  titleModelOverride: model, titleModelVariant: text, fallbackModel: model, fallbackVariant: text, accountSwitchProviders: some, zenModel: text, favoriteModels: models, hiddenModels: models, collapsedModelProviders: some,
  customProviderIcons: [{ mine: 'openai', ' ': 'x', bad: 1 }, {}], customProviderLogos: [{ mine: 'data:image/png;base64,iVBORw0KGgo=', bad: 'x' }, {}], recentModels: models,
  lastSelectedModel: [' openai/gpt-5 ', 'x'.repeat(513)], recentAgents: some, favoriteAgents: some, recentEfforts: [{ 'openai/gpt-5': ['high', 'high', 1] }, {}], lastUsedEfforts: [{ 'openai/gpt-5': 'high', x: 1 }, {}], providerOrder: some,
  leadModelApprovalEnabled: yes, sessionRecapEnabled: no, sessionSuggestionEnabled: yes, sessionWorkEnabled: no, sessionDoneHintEnabled: no, sessionWorkAutoDoneDays: number, sessionReviewOfferEnabled: yes, sessionGoalEnabled: no, sessionGoalChecker: names('small-model', 'classifier'),
  sessionGoalMaxAutoTurns: number, sessionGoalAuditTimeout: names('custom', 'default'), sessionGoalAuditTimeoutSeconds: number, sessionGoalDefaultBudgetEnabled: yes, sessionGoalDefaultBudget: number, sessionCostAlertsEnabled: no, sessionCostWarnThreshold: [7.5, 0, -1, 30], sessionCostCriticalThreshold: [25, 0, 2],
  summarizeLastMessage: yes, summaryThreshold: number, summaryLength: number, maxLastMessageLength: number, showDeletionDialog: no, nativeNotificationsEnabled: yes, notificationMode: names('always', 'hidden-only'), suppressMobilePushWhileDesktopActive: no, notifyOnSubtasks: no, notifyOnCompletion: no,
  notifyOnPullRequests: no, notifyOnWorkDone: no, notifyOnWaitingOnYou: no, notifyOnError: no, notifyOnSubagentErrors: yes, notifyOnQuestion: no, notificationTemplates: [{ completion: { title: 'Mine', message: '{last_message}' }, more: 1 }, {}],
  showOpenCodeUpdateNotifications: no, reportUsage: no, usageDisplayMode: names('remaining', 'used', 'usage'), usageResetDisplay: names('absolute', 'relative', 'countdown'), usageDropdownProviders: some, usageSelectedModels: lists, usageCollapsedFamilies: lists, usageExpandedFamilies: lists,
  usageModelGroups: [{ openai: { customGroups: [{ id: 'g', label: 'G', models: ['a', 1] }, { id: 1 }], modelAssignments: { a: 'g', b: 1 }, renamedGroups: { g: 'x'.repeat(129) } } }, { openai: {} }, { openai: null }, {}],
  globalBehaviorPrompt: text, responseStyleEnabled: yes, responseStylePreset: names('concise', 'detailed', 'mentor', 'noFiller', 'custom'), responseStyleCustomInstructions: text, pwaAppName: [' Mine ', 'x'.repeat(100), ''], pwaOrientation: names('portrait', 'landscape', 'system'),
  mobileKeyboardMode: names('resize-content', 'native'), desktopWindowControlsPosition: names('left', 'right', 'auto'), desktopWindowControlsStyle: names('classic', 'traffic-lights'), inputBarOffset: number,
  projects: [[row('/p/project', { label: 'Renamed', icon: 'star', color: 'red' }), row('/p/other')]], activeProjectId: [pid('/p/other'), '', 'nobody'],
};
// Fields that open the server to others or end what runs. They have scenes of their own.
const alone: Record<string, Json[]> = { useGlobalOpenCodeService: yes, desktopUiPassword: [' Another1! ', ''], managedRemoteTunnelToken: [' token-one ', '', null], managedRemoteTunnelPresetTokens: [{ one: ' token-one ', ' ': 'x', two: '' }, {}] };
// Not accepted from anyone: computed answers, state of one window, what the desktop app writes, old names and names nobody knows.
const registry = JSON.parse(readFileSync(path.join(process.env.OLD ?? path.join(homedir(), 'openchamber-main'), 'packages/web/server/lib/settings/settings-registry.json'), 'utf8')) as { fields: Record<string, unknown> };
const foreign = [...Object.keys(registry.fields).filter((key) => !(key in fields) && !(key in alone)), 'approvedDirectories', 'collapsedProjects', 'projectRemovalVersions', 'version', 'nobodyKnowsThis', 'namedTunnelToken', 'toString'];

const put = (body: Json, tail = ''): Ask => ({ method: 'PUT', path: SETTINGS + tail, body });
const get = (tail = ''): Ask => ({ path: SETTINGS + tail });
const again: Step[] = [get(), { restart: 'stop' }, get()];
// What the server prepares for OpenCode, and random names, belong to other groups.
const scene = (id: string, steps: Step[]): Scene => ({ id: `field-${id}`, steps, brief: true, skip: ['^opencode\\.managed\\.json$', '^openchamber-limit-failover/', '^spaces/owner$', '^opencode-service\\.log$'] });
// A model group without a value ends the whole request with 500, and a list of projects acts on the field beside it.
const single = ['usageModelGroups', 'projects', 'activeProjectId', 'managedLocalTunnelConfigPath'];
const plain = Object.keys(fields).filter((key) => !single.includes(key));
const groups = [...Array.from({ length: Math.ceil(plain.length / 24) }, (_, i) => [String(i + 1).padStart(2, '0'), plain.slice(i * 24, i * 24 + 24)] as const), ...single.map((key) => [key, [key]] as const)];
const all = (keys: readonly string[], value: (key: string) => Json) => Object.fromEntries(keys.map((key) => [key, value(key)]));
const of = (key: string, at = 0) => { const values = fields[key] as Json[]; return values[at % values.length] as Json; };
const wrong: Json[] = [7, -1, 1.5, 'x', '', ' ', 'true', true, false, [], ['x'], [null], {}, { a: 1 }, { a: null }, 'Ünï😀\u0000\n'];

export const scenes: Scene[] = [
  // One server for a group of fields: a start costs more than all of its requests.
  ...groups.map(([name, keys]) => scene(name, [
    // As the interface sends them, one by one, and read back after a restart.
    ...keys.map((key) => put({ [key]: of(key) })), ...again,
    ...keys.flatMap((key) => (fields[key] as Json[]).slice(1).concat(of(key)).map((value) => put({ [key]: value }))), get(),
    // What was saved stays when a wrong value comes, and some fields are cleared by an empty one.
    ...wrong.map((value) => put(all(keys, () => value))), get(),
    put(all(keys, of)), put(all(keys, () => null)), get(), put(all(keys, of)), put(all(keys, () => '')), get(),
    put(all(keys, of), '?surface=mobile'), get(), get('?surface=mobile'), put(all(keys, (key) => of(key, 1)), '?surface=desktop'), get('?surface=vscode'), get('?surface=desktop'),
    put(all(keys, (key) => of(key, 1))), get(), get('?surface=mobile'), get('?surface=desktop'),
  ])),
  // Whether a shared OpenCode is there to join after the restart depends on the machine.
  ...Object.entries(alone).map(([key, values]) => ({ ...scene(`alone-${key}`, [...values.map((value) => put({ [key]: value })), ...wrong.map((value) => put({ [key]: value })), put({ [key]: values[0] as Json }), ...again, put({ [key]: null }), get()]), deaf: true })),
  scene('foreign', [...foreign.map((key) => put({ [key]: 'x' })), put({ ...Object.fromEntries(foreign.map((key) => [key, true])), gitmojiEnabled: true }), put({ ...Object.fromEntries(foreign.map((key) => [key, { a: 1 }])) }), ...again]),
  scene('all', [put(all(plain, of)), ...again, put(all(plain, () => null)), get()]),
  scene('projects-acts', [
    put({ activeProjectId: pid('/p/other'), lastDirectory: '/p/other' }), get(), put({ projects: [row('/p/project')], projectRemovals: { [pid('/p/other')]: 0 } }), get(), put({ projects: [row('/p/project'), row('/p/other')], projectAdditions: { [pid('/p/other')]: 1 }, activeProjectId: pid('/p/other') }),
    ...again, put({ removedProjectIds: [pid('/p/other')] }), put({ projects: null, activeProjectId: null }), put({ projects: [] }), ...again,
  ]),
  // Who hears of a save. The general socket stays silent, and a window knows its own save by its name.
  scene('news', [
    { stream: 'panel', path: '/api/openchamber/events' },
    put({ gitmojiEnabled: true }, '?client=window-1'), put({ gitmojiEnabled: true }, '?client=window-1'), put({ nodeIcon: 'docker', themeId: 'nord' }, '?surface=mobile'), put({ nobodyKnowsThis: 1 }), put({ fontSize: 'x', padding: 80 }),
    put({ activeProjectId: pid('/p/other') }), put({ projects: [row('/p/project')], projectRemovals: { [pid('/p/other')]: 0 } }), put({ defaultModel: 'a/b', attachmentSaveMode: 'all', queueModeEnabled: true }), put({}),
  ]),
];
