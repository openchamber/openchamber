import "../../src/host/install";

import { host, mount, signal, Text, untracked, View } from "nsh";

import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { opencodeClient } from "@/lib/opencode/client";
import { useConfigStore } from "@/stores/useConfigStore";
import { useInlineCommentDraftStore } from "@/stores/useInlineCommentDraftStore";
import { usePermissionHookStore } from "@/stores/usePermissionHookStore";
import { readComposerDraftTarget } from "@/hooks/useComposerAddress";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { probe, recordProbe } from "../../harness/probe";
import { ComposerHost } from "../../src/app/composer/ComposerHost";
import { createDraftQuickWorktree } from "../../src/app/draft/quick-worktree";
import { select } from "../../src/state/bind";
import { getRuntimeKey } from "../../src/state/runtime-switch";
import { Button } from "../../src/ui/button";
import { catalogFor } from "./composer-context-catalog";
import { installComposerContextProviders } from "./composer-context-providers";
import { Toaster } from "../../src/ui/sonner";
import { installComposerSync, nameNewSession, newSessionNamed, pickAtCreate } from "./composer-sync";

const DIRECTORY = "/work/wt";
const OTHER_DIRECTORY = "/work/app";
const lateDirectory = host.params.lateDirectory === "1";
const worktreeDirectory = host.params.worktreeDirectory ?? OTHER_DIRECTORY;
const projectFolder = host.params.projectFolder ?? "";
const agentLoadFails = host.params.agentLoadFails === "1";
const holdAttachment = host.params.holdAttachment === "1";
const projectDirectory = projectFolder ? `/work/app/${projectFolder}` : OTHER_DIRECTORY;
const nestedDirectory = projectFolder ? `${worktreeDirectory}/${projectFolder}` : null;
const shellDirectory = signal(lateDirectory ? "" : DIRECTORY);

installComposerContextProviders();
installComposerSync(DIRECTORY);
useUIStore.setState({ draftStartersVisible: false });
useProjectsStore.setState({
  projects: lateDirectory ? [] : holdAttachment
    ? [{ id: "p1", path: DIRECTORY, label: "Original" }, { id: "p2", path: OTHER_DIRECTORY, label: "Other" }]
    : [{ id: "p1", path: projectDirectory, label: "App" }],
  activeProjectId: lateDirectory ? null : "p1",
});
const git = {
  getGitStatus: async () => ({ current: "main", tracking: null, ahead: 0, behind: 0, files: [], isClean: true }),
  resolveRepositoryPrefix: async (directory: string) => {
    if (directory !== projectDirectory) throw new Error(`Unexpected project directory: ${directory}`);
    return projectFolder;
  },
  validateWorktreeDirectory: async (directory: string, root: string) => {
    const valid = root === worktreeDirectory && directory === `${root}/${projectFolder}`;
    return { valid, insideWorktreeRoot: valid, resolvedWorktreeRoot: root, resolvedCwd: valid ? directory : null };
  },
} satisfies Pick<RuntimeAPIs["git"], "getGitStatus" | "resolveRepositoryPrefix" | "validateWorktreeDirectory">;
// SAFETY: only these Git operations are backed by the fixture.
registerRuntimeAPIs({ git } as RuntimeAPIs);
let releaseCatalog = () => {};
const catalogReady = new Promise<void>((resolve) => { releaseCatalog = () => resolve(); });
let failAgentLoad = () => {};
const failedAgents = new Promise<false>((resolve) => { failAgentLoad = () => resolve(false); });
let agentAttempt: Promise<boolean> | undefined;
const loadNestedCatalog = async (directory: string | null | undefined) => {
  if (!nestedDirectory || directory !== nestedDirectory) return;
  await catalogReady;
  if (useSessionUIStore.getState().newSessionDraft.directoryOverride === nestedDirectory) {
    const catalog = catalogFor("nested");
    useConfigStore.setState({
      ...catalog,
      activeDirectoryKey: nestedDirectory,
      agentsLoaded: !agentLoadFails,
      settingsDefaultsLoaded: true,
      providers: agentLoadFails ? [...catalog.providers, ...catalogFor("alternate", ["low", "high"]).providers] : catalog.providers,
    });
  }
};
useConfigStore.setState({
  providersLoaded: true,
  agentsLoaded: true,
  currentProviderId: "openchamber",
  currentModelId: "auto",
  ...(nestedDirectory ? { ...catalogFor("original"), activeDirectoryKey: DIRECTORY } : {}),
  ...(holdAttachment ? { ...catalogFor("original"), agentSelectionSource: "manual" as const, selectionSource: "manual" as const } : {}),
  // Opening a draft picks the default model from the catalog, and most cases here have none.
  applyDefaultModelAgentSelection: nestedDirectory || holdAttachment ? useConfigStore.getState().applyDefaultModelAgentSelection : () => {},
  activateDirectory: async (directory, options) => {
    probe(`config:${directory}:${options?.preserveManualModel}`)();
    if (directory === nestedDirectory) {
      await loadNestedCatalog(directory);
      if (agentLoadFails) await useConfigStore.getState().loadAgents({ directory });
    } else if (directory) {
      useConfigStore.setState({
        activeDirectoryKey: directory,
        ...(holdAttachment && directory === OTHER_DIRECTORY ? catalogFor("other") : {}),
      });
    }
  },
  loadProviders: async ({ directory } = {}) => {
    probe(`providers:${directory}`)();
    await loadNestedCatalog(directory);
  },
  loadAgents: async ({ directory } = {}) => {
    if (agentLoadFails && directory === nestedDirectory) {
      agentAttempt ??= catalogReady.then(() => {
        probe("agent-load-pending")();
        return failedAgents;
      });
      return agentAttempt;
    }
    await loadNestedCatalog(directory);
    return true;
  },
});
if (host.params.models === "loading") useConfigStore.setState({ providersLoaded: false, agentsLoaded: false, providers: [], agents: [] });
if (host.params.models === "none") useConfigStore.setState({ providers: [], currentProviderId: "", currentModelId: "" });
const getConfig = opencodeClient.getConfig.bind(opencodeClient);
opencodeClient.getConfig = async (directory) => directory === nestedDirectory && nestedDirectory !== null
  ? { default_agent: "nested-agent", model: "nested-provider/nested-model" }
  : getConfig(directory);
usePermissionHookStore.setState({
  refresh: async (directory) => {
    const runtimeKey = getRuntimeKey();
    const lock = directory === nestedDirectory ? "pluginMissing" : null;
    usePermissionHookStore.setState((state) => ({
      present: { ...state.present, [`${runtimeKey}\n${directory}`]: { lock, runtimeKey, at: Date.now() } },
    }));
    probe(`permission:${directory}`)();
  },
});
const setSdkDirectory = opencodeClient.setDirectory.bind(opencodeClient);
opencodeClient.setDirectory = (directory) => {
  probe(`sdk-directory:${directory}`)();
  setSdkDirectory(directory);
};
useSessionUIStore.setState((state) => ({
  newSessionDraft: {
    ...state.newSessionDraft, open: true, target: "project",
    selectedProjectId: lateDirectory ? null : "p1", directoryOverride: lateDirectory ? null : DIRECTORY,
  },
}));

let failSecondOnce = false;
let heldNote: Promise<void> | undefined;
let settleNote = (_error?: Error) => {};
let holdCreate = false;
let rejectCreate = () => {};
let acceptCreate = () => {};
let finishWorktree = () => {};
let holdRepository = false;
let finishRepository = () => {};
let holdNextRead = false;
let releaseAttachment = () => {};
if (holdAttachment) {
  const read = File.prototype.bytes;
  File.prototype.bytes = async function () {
    if (holdNextRead) {
      holdNextRead = false;
      await new Promise<void>((resolve) => {
        releaseAttachment = resolve;
        probe("attachment-reading")();
      });
    }
    return read.call(this);
  };
}

opencodeClient.createSession = async (options, directory) => {
  pickAtCreate(options);
  const id = options?.id ?? "";
  const resolved = directory ?? DIRECTORY;
  let heldCreate: Promise<void> | undefined;
  if (holdCreate) {
    holdCreate = false;
    heldCreate = new Promise<void>((resolve, reject) => {
      acceptCreate = resolve;
      rejectCreate = () => reject(new Error("create refused"));
    });
  }
  await Promise.all([recordProbe(`create:${nameNewSession(id)}:${resolved}`), heldCreate]);
  return {
    id,
    projectID: "p1",
    directory: resolved,
    title: "",
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
};

opencodeClient.addSessionNote = async (note) => {
  const label = note.text.includes("First note") ? "first" : note.text.includes("Second note") ? "second" : "other";
  if (heldNote) {
    const pending = heldNote;
    heldNote = undefined;
    probe("note-pending")();
    await pending;
  }
  if (label === "second" && failSecondOnce) {
    failSecondOnce = false;
    throw new Error("second note refused");
  }
  await recordProbe(`note:${nameNewSession(note.sessionId)}:${label}`);
};

const opened = signal<{ sessionId: string; directory: string } | null>(null);
const allDrafts = select(useInlineCommentDraftStore, (state) => state.drafts);
const draftOpen = select(useSessionUIStore, (state) => state.newSessionDraft.open);
const draftId = select(useSessionUIStore, (state) => state.newSessionDraft.draftId);
const draftDirectory = select(useSessionUIStore, (state) => state.newSessionDraft.directoryOverride);

const sessionName = () => {
  const active = opened();
  return active ? nameNewSession(active.sessionId) : "draft";
};
// A session the store lets go of leaves the screen to the draft, as in the app's shell.
useSessionUIStore.subscribe((state, previous) => {
  if (previous.currentSessionId !== null && state.currentSessionId === null) opened.set(null);
});

const openFolderDraft = (directory: string) => {
  useSessionUIStore.getState().openNewSessionDraft({ target: "project", selectedProjectId: "p1", directoryOverride: directory });
  // The stand keeps one draft per folder, so it has none of its own identity.
  useSessionUIStore.setState((state) => ({ newSessionDraft: { ...state.newSessionDraft, workDraftId: undefined } }));
  opened.set(null);
};

const count = (sessionKey: string, directory: string) => {
  allDrafts();
  return useInlineCommentDraftStore.getState().getDrafts({ directory, sessionKey }).length;
};

const addDraft = (text: string, line: number) => {
  const target = readComposerDraftTarget(DIRECTORY);
  if (!target) throw new Error("Composer did not publish its draft target");
  useInlineCommentDraftStore.getState().addDraft(target, {
    source: "file",
    fileLabel: "src/app.ts",
    startLine: line,
    endLine: line,
    code: `line ${line}`,
    language: "ts",
    text,
  });
};

const renderComposer = () => {
  const active = opened();
  if (active) return untracked(() => (
    <ComposerHost sessionId={active.sessionId} directory={active.directory} draft={false} testID="composer-host" />
  ));
  if (!draftOpen()) return null;
  void draftId();
  return untracked(() => (
    <ComposerHost
      sessionId={null}
      directory={shellDirectory()}
      draft
      testID="composer-host"
      onSent={(result) => {
        if (!result.started) return;
        opened.set({ sessionId: result.sessionId, directory: result.directory });
        useSessionUIStore.setState((state) => ({ currentSessionId: result.sessionId, newSessionDraft: { ...state.newSessionDraft, open: false } }));
      }}
    />
  ));
};

const renderControls = () => (
  <View class="shrink-0" style={{ width: 280 }}>
    <Button testID="add-first" label="Add first" onPress={() => addDraft("First note", 1)} />
    <Button testID="add-second" label="Add second" onPress={() => addDraft("Second note", 2)} />
    <Button testID="fail-second" label="Fail second" onPress={() => { failSecondOnce = true; }} />
    <Text testID="active-session">{`session ${sessionName()}`}</Text>
    <Button testID="hold-note" label="Hold next note" onPress={() => {
      heldNote = new Promise<void>((resolve, reject) => {
        settleNote = (error) => error ? reject(error) : resolve();
      });
    }} />
    <Button testID="release-note" label="Refuse held note" onPress={() => settleNote(new Error("held note refused"))} />
    <Button testID="accept-note" label="Accept held note" onPress={() => settleNote()} />
    <Button testID="hold-create" label="Hold next create" onPress={() => { holdCreate = true; }} />
    <Button testID="accept-create" label="Accept held create" onPress={() => acceptCreate()} />
    <Button testID="reject-create" label="Refuse held create" onPress={() => rejectCreate()} />
    <Button testID="seed-directory" label="Set the shell directory" onPress={() => shellDirectory.set(DIRECTORY)} />
    <Button testID="retarget-draft" label="Change the stored draft folder" onPress={() => {
      useSessionUIStore.setState((state) => ({
        newSessionDraft: { ...state.newSessionDraft, directoryOverride: OTHER_DIRECTORY },
      }));
    }} />
    {holdAttachment && <>
      <Button testID="hold-attachment" label="Hold the next attachment read" onPress={() => { holdNextRead = true; }} />
      <Button testID="release-attachment" label="Finish reading the attachment" onPress={() => releaseAttachment()} />
    </>}
    <Button testID="hold-repository" label="Hold repository check" onPress={() => { holdRepository = true; }} />
    <Button testID="resolve-repository" label="Finish repository check" onPress={() => finishRepository()} />
    <Button testID="start-worktree" label="Start Quick worktree" onPress={() => {
      void createDraftQuickWorktree(null, {
        isRepository: async () => {
          if (!holdRepository) return true;
          holdRepository = false;
          return new Promise<boolean>((resolve) => {
            finishRepository = () => resolve(true);
            probe("repository-pending")();
          });
        },
        create: () => new Promise((resolve) => {
          finishWorktree = () => {
            if (projectFolder) {
              useSessionUIStore.setState({
                availableWorktreesByProject: new Map([[projectDirectory, [{
                  path: worktreeDirectory, projectDirectory, branch: "generated", label: "generated",
                }]]]),
              });
            }
            resolve({ path: worktreeDirectory });
          };
          probe("worktree-pending")();
        }),
      }).then(() => probe("worktree-finished")());
    }} />
    <Button testID="resolve-worktree" label="Finish Quick worktree" onPress={() => finishWorktree()} />
    {nestedDirectory && (
      <View class="flex-row">
        <Button testID="release-catalog" label="Load the target configuration" onPress={() => releaseCatalog()} />
        {agentLoadFails && <Button testID="fail-agent-load" label="Fail the target agent load" onPress={() => failAgentLoad()} />}
      </View>
    )}
    <Button testID="close-draft" label="Close draft" onPress={() => {
      useSessionUIStore.getState().closeNewSessionDraft();
    }} />
    <Button testID="replace-draft" label="New draft" onPress={() => openFolderDraft(DIRECTORY)} />
    <Button testID="open-other-draft" label="New draft in the other folder" onPress={() => openFolderDraft(OTHER_DIRECTORY)} />
    <Button testID="open-created" label="Open created session" onPress={() => opened.set({ sessionId: newSessionNamed("ses_new_1"), directory: DIRECTORY })} />
    <Text testID="draft-directory">{`folder ${draftDirectory()}`}</Text>
    <Text testID="draft-comments">{`draft-comments ${opened() ? 0 : count("draft", draftDirectory() ?? DIRECTORY)}`}</Text>
    <Text testID="session-comments">{`session-comments ${opened() ? count(opened()!.sessionId, opened()!.directory) : 0}`}</Text>
  </View>
);

mount(() => (
  <View class="flex-1 flex-row bg-background">
    <View class="relative min-w-0 flex-1">{renderComposer}</View>
    {renderControls()}
    <Toaster />
  </View>
));
