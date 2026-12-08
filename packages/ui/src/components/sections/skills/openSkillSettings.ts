import { isVSCodeRuntime } from '@/lib/desktop';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { resolveProjectForSessionDirectory } from '@/lib/projectResolution';
import { selectSettingsTarget, settingsTarget } from '@/lib/settings/machine-target';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useUIStore } from '@/stores/useUIStore';

const showSkillsFrom = (directory: string | null | undefined) => {
  const machine = nodeIdOfLocation(directory);
  const project = machine ? null : resolveProjectForSessionDirectory(useProjectsStore.getState().projects, useSessionUIStore.getState().availableWorktreesByProject, directory ?? null);
  for (const checkout of [directory || null, project?.path ?? null, null]) {
    selectSettingsTarget('library', machine, checkout);
    if (settingsTarget('library').available) return;
  }
};

export const openSkillSettings = (name: string, directory: string | null | undefined): void => {
  if (!isVSCodeRuntime()) showSkillsFrom(directory);
  useSkillsStore.getState().setSelectedSkill(name);
  const ui = useUIStore.getState();
  ui.setSettingsPage('skills.installed');
  ui.setSettingsDialogOpen(true);
};
