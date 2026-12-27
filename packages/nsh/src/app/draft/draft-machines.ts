import { cleanup, computed, type Accessor } from "nsh";

import { resolveDraftMachineState } from "@/components/chat/composer/state/machineTargetOptions";
import { useMachineWorktreeOptions } from "@/components/chat/composer/state/useMachineWorktreeOptions";
import { useMachineBranch } from "@/hooks/useMachineBranch";
import { formatDirectoryName } from "@/lib/directoryDisplay";
import { machinePathOf } from "@/lib/locations/location";
import { chooseAutoTarget } from "@/lib/locations/nodes-api";
import { isAutoModel } from "@/lib/routing/autoModel";
import { useConfigStore } from "@/stores/useConfigStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { toast } from "../../ui/toast";
import type { DraftTarget } from "./draft-target";

export function createDraftMachines(target: Accessor<DraftTarget>, shown: Accessor<boolean>, refreshes: Accessor<number>) {
  const rootBranch = useHook(() => useMachineBranch(shown() ? target().selectedMachineRoot : null));
  const branchOptions = computed(() => {
    const { machineRootOptions, selectedMachineRoot } = target();
    const branch = rootBranch();
    return machineRootOptions.map((option) => (option.value === selectedMachineRoot
      ? { ...option, label: branch ?? formatDirectoryName(machinePathOf(option.value)) }
      : option));
  });
  const worktreeOptions = useHook(() => {
    const { selectedProject, selectedDirectory } = target();
    return useMachineWorktreeOptions(
      shown() && selectedProject.kind !== "chat",
      selectedProject.id,
      branchOptions(),
      `${refreshes()}\n${selectedDirectory ?? ""}`,
    );
  });
  const state = computed(() => {
    const { selectedMachineId, machineOptions, selectedProject } = target();
    return resolveDraftMachineState(
      selectedMachineId, machineOptions, branchOptions(), worktreeOptions(), selectedProject.path, t("chat.chatInput.machines.thisComputer"),
    );
  });
  return { branchOptions, worktreeOptions, state };
}

export function createAutoMachinePick(onDirectoryChange: (directory: string) => void) {
  let pending: AbortController | null = null;
  cleanup(() => pending?.abort());
  return (projectDirectory: string | null) => {
    const draft = useSessionUIStore.getState().newSessionDraft;
    if (!projectDirectory || !draft.open) return;
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    const sameRuntime = captureRuntimeInstance();
    const { currentProviderId, currentModelId } = useConfigStore.getState();
    const model = currentProviderId && currentModelId && !isAutoModel(currentProviderId, currentModelId) ? `${currentProviderId}/${currentModelId}` : null;
    const stillWanted = () => {
      if (controller.signal.aborted || !sameRuntime() || useSessionUIStore.getState().newSessionDraft !== draft) return false;
      const selected = useConfigStore.getState();
      return selected.currentProviderId === currentProviderId && selected.currentModelId === currentModelId;
    };
    void chooseAutoTarget(projectDirectory, model, controller.signal).then((choice) => {
      if (!stillWanted()) return;
      if (!choice.target || !choice.directory) {
        const reasons = choice.passed.map(({ name, reason }) => `${name}: ${reason}`).join("\n");
        toast.error(t("chat.chatInput.machines.autoNone"), reasons ? { description: reasons } : undefined);
        return;
      }
      onDirectoryChange(choice.directory);
      toast.success(choice.target.kind === "node"
        ? t("chat.chatInput.machines.autoPicked", { machine: choice.target.name })
        : t("chat.chatInput.machines.autoPickedHere"));
    }, () => {
      if (stillWanted()) toast.error(t("chat.chatInput.machines.autoFailed"));
    });
  };
}
