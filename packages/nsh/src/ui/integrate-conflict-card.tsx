import { effect, keymap, signal, Text, View } from "nsh";

import type { IntegrateConflict, IntegrateAbortResult, IntegrateInProgress, IntegrateResult } from "@/lib/git/integrateWorktreeCommits";
import type { MagicPromptSnapshot } from "@/lib/magicPrompts";
import { normalizePath } from "@/lib/pathNormalization";
import type { ProjectRef } from "@/lib/worktrees/worktreeManager";
import { useProjectsStore } from "@/stores/useProjectsStore";
import type { SyntheticContextPart } from "@/sync/input-store";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { captureRuntimeInstance } from "../state/runtime-switch";
import { Button } from "./button";
import type { ButtonProps } from "./button";
import { FOCUS_FILL } from "./focus";
import { Icon } from "./icon";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";

type DraftOptions = {
  directoryOverride: string;
  selectedProjectId?: string;
  preserveDirectoryOverride: true;
  initialPrompt: string;
  syntheticParts: SyntheticContextPart[];
};

export type IntegrateConflictCardProps = {
  conflict: IntegrateConflict;
  directory: string;
  onActed: () => Promise<void>;
  onSettled: () => void;
  currentSessionId?: string | null;
  acting?: boolean;
  abortIntegrate?: (state: IntegrateInProgress) => Promise<IntegrateAbortResult>;
  continueIntegrate?: (state: IntegrateInProgress) => Promise<IntegrateResult>;
  listIntegrateConflicts?: (directory: string) => Promise<IntegrateConflict[]>;
  machinePathOf?: (directory: string) => string;
  loadMagicPrompts?: (directory: string) => Promise<MagicPromptSnapshot>;
  resolveProjectOfRepository?: (directory: string, repoRoot: string) => ProjectRef | null;
  recordIntegrateCheckout?: (project: ProjectRef, repositoryRoot: string, checkout: string) => void;
  openNewSessionDraft?: (options: DraftOptions) => void;
  setPendingInputText?: (text: string, mode: "replace") => void;
  setPendingSyntheticParts?: (parts: SyntheticContextPart[]) => void;
  formatDirectoryName?: (directory: string) => string;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px] text-muted-foreground";
const FILE_TEXT = "text-xs leading-4 text-muted-foreground";
const ACTION_FOCUS = {
  default: FOCUS_FILL,
  ghost: "focus-visible:bg-btn-ghost-bg-hover",
  secondary: "focus-visible:bg-btn-secondary-bg-hover",
};

function buildConflictContext(payload: IntegrateConflict, prompts: MagicPromptSnapshot, machinePathOf: (directory: string) => string) {
  const { state, details } = payload;
  const repoRoot = machinePathOf(state.repoRoot);
  const tempWorktreePath = machinePathOf(state.tempWorktreePath);
  const visibleText = prompts.render("git.integrate.cherrypick.resolve.visible", {
    current_commit: state.currentCommit,
    target_branch: state.targetBranch,
  });
  const instructionsText = prompts.render("git.integrate.cherrypick.resolve.instructions", {
    repo_root: repoRoot,
    temp_worktree_path: tempWorktreePath,
    source_branch: state.sourceBranch,
    target_branch: state.targetBranch,
    current_commit: state.currentCommit,
  });
  const payloadText = `Cherry-pick conflict context (JSON)\n${JSON.stringify({
    repoRoot,
    tempWorktreePath,
    sourceBranch: state.sourceBranch,
    targetBranch: state.targetBranch,
    currentCommit: state.currentCommit,
    remainingCommits: state.remainingCommits,
    statusPorcelain: details.statusPorcelain,
    unmergedFiles: details.unmergedFiles,
    currentPatchMeta: details.currentPatchMeta,
    currentPatch: details.currentPatch,
    diff: details.diff,
  }, null, 2)}`;
  const syntheticParts: SyntheticContextPart[] = [
    { text: instructionsText, synthetic: true },
    { text: payloadText, synthetic: true },
  ];
  return { visibleText, syntheticParts };
}

function ConflictAction(props: {
  testID?: string;
  label: string;
  tooltip: string;
  variant?: Extract<ButtonProps["variant"], keyof typeof ACTION_FOCUS>;
  disabled?: boolean;
  resolve?: boolean;
  onPress: () => void;
}) {
  const hoveredOpen = signal(false);
  const keyboardOpen = signal(false);
  const dismissed = signal(false);
  let pointerInside = false;
  const dismiss = () => {
    dismissed.set(true);
    hoveredOpen.set(false);
    keyboardOpen.set(false);
  };
  effect(() => {
    if (hoveredOpen() || keyboardOpen()) return keymap.bind("escape", dismiss);
  });

  return (
    <View
      class="shrink-0"
      onMouseEnter={() => { pointerInside = true; }}
      onMouseLeave={() => {
        pointerInside = false;
        dismissed.set(false);
      }}
      onFocusIn={() => {
        if (!pointerInside) keyboardOpen.set(true);
      }}
      onFocusOut={() => {
        keyboardOpen.set(false);
        dismissed.set(false);
      }}
    >
      <Tooltip
        testID={props.testID ? `${props.testID}-tooltip` : undefined}
        sideOffset={8}
        open={dismissed() ? false : keyboardOpen() ? true : undefined}
        onOpenChange={(open) => hoveredOpen.set(open)}
        content={<Text>{props.tooltip}</Text>}
      >
        <Button
          testID={props.testID}
          size="sm"
          variant={props.variant}
          class={`${META} ${ACTION_FOCUS[props.variant ?? "default"]} ${props.resolve ? "gap-1 px-2" : ""}`}
          disabled={props.disabled}
          accessibilityLabel={props.label}
          onPress={() => {
            if (keyboardOpen() || hoveredOpen()) dismiss();
            props.onPress();
          }}
        >
          {props.resolve ? <Icon name="sparkling" class="size-3.5" /> : null}
          <Text>{props.label}</Text>
        </Button>
      </Tooltip>
    </View>
  );
}

export function IntegrateConflictCard(props: IntegrateConflictCardProps) {
  const pending = signal(false);
  const acting = () => props.acting || pending();
  const state = () => props.conflict.state;
  const files = () => props.conflict.details.unmergedFiles;
  const hasConflicts = () => !state().finish && files().length > 0;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const currentSessionId = () => props.currentSessionId === undefined
    ? useSessionUIStore((store) => store.currentSessionId)
    : props.currentSessionId;

  const resolveWithAi = async (useNewSession: boolean) => {
    const shown = props.conflict;
    const {
      directory, listIntegrateConflicts, machinePathOf, loadMagicPrompts, resolveProjectOfRepository,
      recordIntegrateCheckout, setPendingInputText, setPendingSyntheticParts, onActed,
    } = props;
    const openNewSessionDraft = props.openNewSessionDraft ?? useSessionUIStore.getState().openNewSessionDraft;
    const sessionId = props.currentSessionId === undefined ? useSessionUIStore.getState().currentSessionId : props.currentSessionId;
    const isCurrent = captureRuntimeInstance();
    if (!listIntegrateConflicts || !machinePathOf || !loadMagicPrompts) {
      toast.error(t("magicPrompts.toast.loadFailed"));
      return;
    }

    let payload: IntegrateConflict;
    let context: ReturnType<typeof buildConflictContext>;
    try {
      const current = (await listIntegrateConflicts(shown.state.repoRoot))
        .find((entry) => entry.state.tempWorktreePath === shown.state.tempWorktreePath);
      if (!isCurrent()) return;
      if (current?.state.revision !== shown.state.revision) {
        toast.message(t(current ? "gitView.integrate.conflict.changed" : "gitView.integrate.conflict.gone"));
        await onActed();
        return;
      }
      payload = current;
      context = buildConflictContext(payload, await loadMagicPrompts(payload.state.repoRoot), machinePathOf);
    } catch (error) {
      if (isCurrent()) toast.error(t("magicPrompts.toast.loadFailed"), { description: error instanceof Error ? error.message : undefined });
      return;
    }
    if (!isCurrent()) return;

    if (useNewSession) {
      const { repoRoot, tempWorktreePath } = payload.state;
      const root = normalizePath(repoRoot);
      const project = useProjectsStore.getState().projects.find((entry) => normalizePath(entry.path) === root)
        ?? resolveProjectOfRepository?.(directory, repoRoot);
      if (project) recordIntegrateCheckout?.(project, repoRoot, tempWorktreePath);
      openNewSessionDraft({
        directoryOverride: tempWorktreePath,
        selectedProjectId: project?.id,
        preserveDirectoryOverride: true,
        initialPrompt: context.visibleText,
        syntheticParts: context.syntheticParts,
      });
      return;
    }

    if (!sessionId) {
      toast.error(t("gitView.integrate.noActiveSession"), { description: t("gitView.integrate.noActiveSessionDescription") });
      return;
    }
    if (!setPendingInputText || !setPendingSyntheticParts) {
      toast.error(t("magicPrompts.toast.loadFailed"));
      return;
    }
    setPendingInputText(context.visibleText, "replace");
    setPendingSyntheticParts(context.syntheticParts);
  };

  const act = async (action: "abort" | "continue") => {
    if (acting()) return;
    const { conflict, onActed, onSettled, formatDirectoryName } = props;
    const perform = action === "abort" ? props.abortIntegrate : props.continueIntegrate;
    const isCurrent = captureRuntimeInstance();
    pending.set(true);
    try {
      if (!perform) {
        toast.error(t("gitView.integrate.cherryPickContinueFailedToast"));
        return;
      }
      const result = await perform(conflict.state);
      if (!isCurrent()) return;
      if (result.kind === "busy") {
        toast.error(t("gitView.integrate.conflict.busy"));
      } else if (result.kind === "gone") {
        toast.message(t("gitView.integrate.conflict.gone"));
      } else if (result.kind === "conflict") {
        if (result.reason === "changed") toast.message(t("gitView.integrate.conflict.changed"));
        if (result.reason === "sessionsHeld") toast.message(t("gitView.integrate.conflict.sessionsHeld"));
      } else {
        if (result.kind === "success") toast.success(t("gitView.integrate.cherryPickFinishedToast"));
        else toast.message(t("gitView.integrate.cherryPickAbortedToast"));
        if (result.kind === "kept" || (result.kind === "success" && result.kept === true)) {
          toast.error(t("gitView.integrate.conflict.kept"));
        }
        if (result.kind !== "noop" && result.sessionsMoved && result.sessionsDirectory) {
          toast.info(t("sessions.sidebar.session.restore.relocatedTitle"), {
            description: t("sessions.sidebar.session.restore.relocatedDescription", {
              project: formatDirectoryName?.(result.sessionsDirectory) ?? result.sessionsDirectory,
            }),
          });
        }
        onSettled();
      }
    } catch (error) {
      if (isCurrent()) toast.error(t("gitView.integrate.cherryPickContinueFailedToast"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      pending.set(false);
      if (isCurrent()) await onActed();
    }
  };

  return (
    <View testID={props.testID} class="min-w-0 gap-2 rounded-[7px] bg-oc-tile p-3 text-foreground antialiased">
      <Text testID={id("branches")} class={`${MICRO} truncate`}>
        {`${state().sourceBranch} → ${state().targetBranch}`}
      </Text>
      {state().finish ? (
        <Text testID={id("sessions-held")} class={`${META} break-words`}>{t("gitView.integrate.conflict.sessionsHeld")}</Text>
      ) : null}
      {props.conflict.message ? (
        <Text testID={id("message")} class={`${META} break-words`}>{props.conflict.message}</Text>
      ) : null}
      {hasConflicts() ? (
        <>
          <Text testID={id("count")} class={META}>{t("gitView.integrate.conflictsInFiles", { count: files().length })}</Text>
          <Text testID={id("commit")} class={`${MICRO} leading-[18px]`}>
            {`${t("gitView.integrate.currentCommit")}: `}<Text class="font-mono">{state().currentCommit.slice(0, 7)}</Text>
          </Text>
          <View testID={id("files")} class="flex-row flex-wrap gap-1.5">
            {files().slice(0, 6).map((file, index) => (
              <View testID={id(`file-${index}`)} class="max-w-full rounded-[4px] bg-tile-inset px-2 py-0.5">
                <Text class={`font-mono ${FILE_TEXT}`}>{file}</Text>
              </View>
            ))}
            {files().length > 6 ? (
              <Text testID={id("more-files")} class={FILE_TEXT}>{t("gitView.integrate.moreFiles", { count: files().length - 6 })}</Text>
            ) : null}
          </View>
        </>
      ) : null}
      <View testID={id("actions")} class="flex-row flex-wrap items-center gap-2 pt-1">
        {!state().finish ? (
          <ConflictAction testID={id("abort")} label={t("gitView.operation.abort")} tooltip={t("contextTooltips.git.abortOperation")}
            variant="ghost" disabled={acting()} onPress={() => void act("abort")} />
        ) : null}
        {hasConflicts() ? (
          <>
            <ConflictAction testID={id("current")} label={t("gitView.integrate.currentSession")} tooltip={t("contextTooltips.git.resolveInCurrentSession")}
              variant="secondary" disabled={!currentSessionId()} resolve onPress={() => void resolveWithAi(false)} />
            <ConflictAction testID={id("new")} label={t("gitView.integrate.newSession")} tooltip={t("contextTooltips.git.resolveInNewSession")}
              variant="secondary" resolve onPress={() => void resolveWithAi(true)} />
          </>
        ) : null}
        <ConflictAction testID={id("continue")} label={t("gitView.operation.continue")} tooltip={t("contextTooltips.git.continueOperation")}
          disabled={acting()} onPress={() => void act("continue")} />
      </View>
    </View>
  );
}
