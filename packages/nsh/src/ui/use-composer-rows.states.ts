import type { useComposerRows as useReactComposerRows } from "@/components/chat/composer/input/useComposerRows";

type ReactDependencies = Parameters<typeof useReactComposerRows>[0];

type Options = {
  mobile?: boolean;
  btw?: boolean;
  draft?: boolean;
  missing?: boolean;
  paused?: boolean;
  setup?: boolean;
  creating?: boolean;
  created?: boolean;
  space?: boolean;
  machine?: boolean;
  agent?: "next" | "automatic" | "same" | "reconciling" | "queued" | "picked-queued" | "waiting" | "local" | "shell";
  suggestion?: "visible" | "content" | "queue" | "form" | "btw-panel";
  context?: boolean;
  inactive?: boolean;
  width?: number;
  rtl?: boolean;
};
const state = (name: string, options: Options = {}) => ({
  id: `use-composer-rows-${name}`, directory: `/composer-fixture/${name}`, sessionId: `ses_${name}`,
  width: options.width ?? 560, direction: options.rtl ? "rtl" as const : "ltr" as const, options,
});

export const composerRowsStates = [
  state("existing"),
  state("draft", { draft: true }),
  state("btw", { btw: true }),
  state("missing", { missing: true }),
  state("missing-with-paused", { missing: true, paused: true }),
  state("paused", { paused: true }),
  state("setup", { creating: true, setup: true }),
  state("creating", { creating: true, draft: true }),
  state("created", { creating: true, created: true, draft: true }),
  state("space", { draft: true, space: true }),
  state("machine", { draft: true, machine: true }),
  state("mobile", { mobile: true, width: 350 }),
  state("mobile-btw", { mobile: true, btw: true, width: 350 }),
  state("agent-next", { agent: "next" }),
  state("agent-automatic", { agent: "automatic" }),
  state("agent-same", { agent: "same" }),
  state("agent-reconciling", { agent: "reconciling" }),
  state("agent-queued", { agent: "queued" }),
  state("agent-picked", { agent: "picked-queued" }),
  state("agent-waiting", { agent: "waiting" }),
  state("agent-local", { agent: "local" }),
  state("agent-shell", { agent: "shell" }),
  state("suggestion", { suggestion: "visible" }),
  state("suggestion-content", { suggestion: "content" }),
  state("suggestion-queue", { suggestion: "queue" }),
  state("suggestion-form", { suggestion: "form" }),
  state("suggestion-btw-panel", { suggestion: "btw-panel" }),
  state("suggestion-mobile", { suggestion: "visible", mobile: true, width: 350 }),
  state("context", { context: true }),
  state("context-inactive", { context: true, inactive: true }),
  state("narrow", { draft: true, machine: true, width: 260 }),
  state("rtl", { draft: true, machine: true, width: 290, rtl: true }),
];

const noop = () => undefined;
export const composerRowsDependencyFixture = (frame: (typeof composerRowsStates)[number]): Omit<ReactDependencies, "i18n"> => {
  const { options, sessionId, directory } = frame;
  const agent = options.agent;
  const content = options.suggestion === "content" || agent === "queued" || agent === "picked-queued" || agent === "waiting" || agent === "local";
  const mobile = Boolean(options.mobile);
  const busy = Boolean(content && agent);
  return {
    props: { active: !options.inactive },
    showAgentStatus: Boolean(agent),
    isLocalPrompt: agent === "local",
    draftText: { setMessage: noop },
    editorState: { composerRef: { current: null } },
    preferences: { isMobile: mobile },
    mobileShell: {
      mobileComposerExpanded: false,
      mobileShell: {
        expanded: false, focused: false, overlayHostBusy: false, dictationActive: false, expand: noop, onDictationActiveChange: noop,
        holdDictationSend: noop, holdSend: noop, onEditorFocus: noop, onEditorBlur: noop, skipNextOverlayCloseRestore: noop, cancelOverlayCloseRestore: noop,
      },
    },
    inlineContext: { hasDrafts: Boolean(options.context), inlineDraftTarget: options.context ? { directory, sessionKey: sessionId } : null },
    referenceActions: { openAttachmentByName: noop },
    sendAvailability: { hasContent: content, pendingFirstSend: options.creating ? { draftId: 1, sessionCreated: options.created ?? false } : null, isPageWaiting: agent === "waiting" },
    sessionScope: {
      newSessionDraftOpen: Boolean(options.draft), isBtwActive: Boolean(options.btw), isBtwPanelVisible: Boolean(options.btw || options.suggestion === "btw-panel"),
      hasPendingForm: options.suggestion === "form", currentSessionId: options.draft ? null : sessionId, currentSessionDirectoryForSync: directory,
      currentDirectory: directory, setReviewDialogOpen: noop,
      sessionFolder: { tracked: true, missing: Boolean(options.missing), confirmed: Boolean(options.missing), recheck: noop, markMissing: noop, clearSendMark: noop },
      trustPausedDirectory: options.paused ? directory : null, btwComposerSessionId: options.btw ? "ses_btw" : null, inputMode: agent === "shell" ? "shell" : "normal",
    },
    queueState: {
      queuedMessages: options.suggestion === "queue" ? [{ id: "fixture", createdAt: 0, content: "Queued", text: "Queued" }] : [],
      parentMessageQueueTarget: null,
      followUpBehavior: busy ? "queue" : "steer",
    },
    draftTarget: { showDraftTargetSelectors: Boolean(options.draft), messageWaitsForSpace: Boolean(options.space), unavailableDraftMachine: options.machine ? "Дуже довга назва машини" : null },
    selection: {
      currentAgentName: "plan",
      currentProviderId: agent === "picked-queued" ? "fixture" : "",
      currentModelId: agent === "picked-queued" ? "test-model" : "",
      effectiveBtwSelection: { agent: "plan", model: null, variant: undefined },
      agentStatus: { promptAgent: "plan", recordedAgent: agent === "same" ? "plan" : "build", pickedAgent: agent === "picked-queued" ? "plan" : null, reconcilingAgent: agent === "reconciling", routedByAuto: agent === "automatic", catalog: [] },
    },
    queueActions: { handleQueuedMessageEdit: noop, handleQueuedMessageSend: noop },
    sessionLifecycle: { sessionPhase: busy ? "busy" : "idle", currentSessionPhase: busy ? "busy" : "idle", autoReviewRunning: false, handleOpenMobilePanel: noop },
    editorActions: { handleCycleThinking: noop, handleOpenThinkingPanel: noop, handleCycleAgent: noop },
    referencePicker: { handleOpenAgentPanel: noop },
  };
};
