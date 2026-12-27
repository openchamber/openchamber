import { computed, untracked } from "nsh";
import { useMemo } from "react";

import { reservedComposerCommandNames } from "@/components/chat/composer/submit/guestCommands";
import { buildScheduledTaskPayload, toDraft, validateDraft } from "@/components/session/scheduledTaskEditorDraft";
import { useScheduledTaskTargets } from "@/components/session/useScheduledTaskTargets";
import { useChatSearchDirectory } from "@/hooks/useChatSearchDirectory";
import { useComposerConfigDirectory } from "@/hooks/useComposerConfigDirectory";
import { useEffectiveDirectory } from "@/hooks/useEffectiveDirectory";
import { useGuestCommands } from "@/hooks/useGuestSurfaces";
import { CRON_EXAMPLES, getNextRuns, isValidCronExpression } from "@/lib/cron";
import { canonicalizeTimezone } from "@/lib/timezones";
import { getRootBranch } from "@/lib/worktrees/worktreeStatus";
import { isCommandOfferedInComposer, selectCommandsForComposer, useCommandsStore } from "@/stores/useCommandsStore";
import { useUIStore } from "@/stores/useUIStore";

import { useHook } from "../../state/hooks/use-hook";
import type { ScheduledTaskEditorSources, ScheduledTaskPromptData } from "../../ui/scheduled-task-editor-sources";
import { createMentionFiles } from "../composer/mention-files";
import { useProjectBranches } from "../git/project-branches";

const timezoneNames = globalThis.Intl?.supportedValuesOf?.("timeZone");
const timezones = timezoneNames ? [...new Set(timezoneNames.map(canonicalizeTimezone))] : undefined;

function promptData(): ScheduledTaskPromptData {
  const target = useHook(() => useComposerConfigDirectory(useEffectiveDirectory()));
  const found = useHook(() => {
    const commands = useCommandsStore((state) => selectCommandsForComposer(state, target()));
    const reserved = useMemo(() => reservedComposerCommandNames(commands), [commands]);
    return { commands, guestCommands: useGuestCommands(reserved) };
  });
  const searchDirectory = useHook(() => useChatSearchDirectory() ?? "");
  const refreshCommands = computed(() => {
    const place = target();
    return () => {
      if (place.status === "resolved") void untracked(() => useCommandsStore.getState().loadCommands(place.directory));
    };
  });
  return {
    commands: computed(() => {
      const goals = useUIStore((state) => state.sessionGoalEnabled);
      const { commands, guestCommands } = found();
      return { guestCommands, commandsWithMetadata: commands.filter((command) => isCommandOfferedInComposer(command, goals)), refreshCommands: refreshCommands() };
    }),
    mentions: createMentionFiles(searchDirectory),
  };
}

export const taskEditorSources: ScheduledTaskEditorSources = {
  drafts: { toDraft, validate: validateDraft, buildPayload: buildScheduledTaskPayload },
  cron: { isValid: isValidCronExpression, nextRuns: getNextRuns, examples: CRON_EXAMPLES },
  timezones,
  connect: ({ open, projectId, projectPath }) => ({
    targets: useHook(() => useScheduledTaskTargets({ open: open(), projectId: projectId() })),
    branches: useHook(() => useProjectBranches(projectPath())),
    rootBranch: computed(() => {
      const path = open() ? projectPath() : null;
      return path ? getRootBranch(path).catch(() => null) : null;
    }),
    prompt: promptData(),
  }),
};
