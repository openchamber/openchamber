import { cleanup, host, keymap, signal, View } from "nsh";

import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { NewWorktreeDialog } from "../../src/ui/new-worktree-dialog";
import type { NewWorktreeHost } from "../../src/ui/new-worktree-dialog";
import { WORKTREE_BRANCHES, WORKTREE_ID, WORKTREE_PATH, WORKTREE_PROJECT, worktreeContext, worktreeStates } from "../../src/ui/new-worktree-dialog.states";
import type { WorktreeFixture } from "../../src/ui/new-worktree-dialog.states";
import { probe } from "../probe";

function Scene({ state }: { state: WorktreeFixture }) {
  const oldMobile = useUIStore.getState().isMobile;
  const oldWorktrees = useSessionUIStore.getState().availableWorktreesByProject;
  const random = Math.random;
  Math.random = () => 0;
  useUIStore.setState({ isMobile: Boolean(state.mobile) });
  cleanup(() => {
    Math.random = random;
    useUIStore.setState({ isMobile: oldMobile });
    useSessionUIStore.setState({ availableWorktreesByProject: oldWorktrees });
  });
  const open = signal(!state.closed);
  const draft = signal("created-draft");
  const refreshNames = () => {
    useSessionUIStore.setState({ availableWorktreesByProject: new Map(oldWorktrees) });
    probe("names-refreshed")();
  };
  keymap.bind("f6", refreshNames, { when: "always" });
  const provider = state.selection?.source === "repository" ? state.selection.reference.provider : "github";
  const fallback = unknownProviderDescriptor(provider);
  const descriptor = provider === "review-host" ? {
    ...fallback, label: "Review Host", icon: { path: "M12 2L2 22h20L12 2z" },
    terminology: { ...fallback.terminology, changeRequest: "change" as const, abbreviation: "CL", promptNoun: "change" },
    features: { ...fallback.features, branchHeads: false },
  } : { ...fallback, label: "GitHub", icon: { sprite: "github" as const, filledSprite: "github-fill" as const } };
  let finishAttachment: (() => void) | undefined;
  const runtime: NewWorktreeHost = {
    fetchBranches: (project, remote) => probe(`fetch:${project.path}:${remote ?? "local"}`)(),
    validate: async (_project, args) => {
      probe(`validate:${args.branchName}:${args.worktreeName}`)();
      if (state.busyBranch) return { ok: false, errors: [{ code: "branch_in_use", message: "Already checked out" }] };
      if (state.validationError) return { ok: false, errors: [{ code: "worktree_exists", message: "This worktree folder is already used" }] };
      return { ok: true, errors: [] };
    },
    create: async (project, args) => {
      probe(`create:${project.id}:${args.mode}:${args.branchName ?? args.existingBranch}:${args.worktreeName}:${args.startRef ?? ""}`)();
      probe(`setup:${project.id}:trusted-project-setup`)();
      if (state.keepCreating) await new Promise<void>(() => {});
      if (state.createError) throw new Error("Cannot create the worktree");
      return {
        path: WORKTREE_PATH,
        name: args.worktreeName ?? "",
        branch: args.branchName,
        checkoutTrust: state.trusted ? async () => ({
          actions: ["trusted-project-setup"],
          decide: async (choice) => { probe(`trust:${choice}`)(); },
        }) : undefined,
      };
    },
    attachReference: async (selection) => {
      const target = draft();
      const title = selection.source === "repository" ? selection.reference.title : selection.item.title;
      await new Promise<void>((resolve) => { finishAttachment = resolve; });
      probe(`attach:${target}:${title}`)();
      return undefined;
    },
  };
  return <View testID={`${WORKTREE_ID}-frame`} style={{ direction: state.rtl ? "rtl" : "ltr" }} class="gap-2">
    <View class="flex-row gap-2">
      <Button testID={`${WORKTREE_ID}-open`} label="Open dialog" size="xs" onPress={() => open.set(true)} />
      <Button testID={`${WORKTREE_ID}-other-draft`} label="Open another draft" size="xs" onPress={() => { draft.set("later-draft"); finishAttachment?.(); }} />
      <Button testID={`${WORKTREE_ID}-refresh-names`} label="Refresh worktree names" size="xs" onPress={refreshNames} />
    </View>
    <NewWorktreeDialog testID={WORKTREE_ID} open={open()} onOpenChange={(next) => { open.set(next); probe(`open:${next}`)(); }}
      project={WORKTREE_PROJECT} onWorktreeCreated={(path) => probe(`created:${path}`)()} initialSelection={state.selection} initialSourceBranch={state.sourceBranch}
      branches={state.loading ? undefined : WORKTREE_BRANCHES} branchesFetchedAt={state.loading ? 0 : 1} isLoadingBranches={state.loading}
      rootBranch="main" repositoryContext={state.offline ? "missing" : worktreeContext(provider)} repositoryReady={!state.offline}
      repositoryDescriptor={descriptor} trackerSources={state.name === "tracker" ? [{ id: "linear", name: "Linear" }] : undefined}
      guestAttachItems={state.name === "guest" ? [{ id: "fixture-board", name: "Project Board", icon: "window", mode: "dialog" }] : undefined}
      usesCreateCommand={state.command} host={runtime} />
  </View>;
}

export function NewWorktreeDialogFixture() {
  const selected = signal(worktreeStates.find((state) => state.name === host.params.state) ?? worktreeStates[0]);
  return <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
    <View class="flex-row flex-wrap gap-1">
      {worktreeStates.map((state) => <Button testID={`${WORKTREE_ID}-state-${state.name}`} label={state.name} size="xs" onPress={() => selected.set(state)} />)}
      <Button testID={`${WORKTREE_ID}-arabic`} label="العربية" size="xs" onPress={() => void showLocale("ar")} />
    </View>
    {() => { const state = selected(); return <Scene state={state} />; }}
  </View>;
}
