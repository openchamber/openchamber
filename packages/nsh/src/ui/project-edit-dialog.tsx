import { computed, effect, platform, signal, untracked, View, windowSize } from "nsh";

import type { ProjectSettingsTab } from "@/components/sections/projects/projectSettingsTabs";
import type { ProjectIdentitySaveData } from "@/components/sections/projects/useProjectIdentityForm";
import { useProjectSetup } from "@/components/sections/projects/useProjectSetup";
import type { ProjectEntry } from "@/lib/api/types";
import { useUIStore } from "@/stores/useUIStore";

import { direction, t } from "../lib/i18n";
import { useHook } from "../state/hooks/use-hook";
import { Dialog, DialogContent } from "./dialog/dialog";
import { Icon } from "./icon";
import { ProjectSettingsPanel } from "./project-settings-panel";
import type { ProjectSettingsSupport } from "./project-settings-panel";

export type ProjectEditDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  project: ProjectEntry | null;
  onSave: (data: ProjectIdentitySaveData) => void | Promise<void>;
  support?: ProjectSettingsSupport;
  testID?: string;
};

export function ProjectEditDialog(props: ProjectEditDialogProps) {
  const tab = signal<ProjectSettingsTab>("general");
  effect(() => {
    if (props.open) tab.set("general");
  });

  const openWorktrees = () => {
    const id = props.project?.id;
    if (!id) return;
    props.onOpenChange(false);
    useUIStore.getState().setWorktreesPageProjectId(id);
  };

  const setupRef = computed(() => ({ id: props.project?.id ?? "", path: props.project?.path ?? "" }));
  const setup = useHook(() => useProjectSetup(setupRef()));
  const sheet = platform.idiom === "phone";
  const showPanel = computed(() => props.open && props.project !== null);
  const panel = () => {
    if (!showPanel()) return null;
    const initialProject = untracked(() => props.project);
    if (!initialProject) return null;
    return (
      <ProjectSettingsPanel
        {...props.support}
        frame="dialog"
        project={props.project ?? initialProject}
        onIdentitySave={props.onSave}
        tab={tab()}
        onTabChange={(next: ProjectSettingsTab) => tab.set(next)}
        onOpenWorktrees={props.project?.id ? openWorktrees : undefined}
        setupState={setup()}
        testID={props.testID ? `${props.testID}-panel` : undefined}
      />
    );
  };

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent
        testID={props.testID}
        backdropTestID={props.testID ? `${props.testID}-backdrop` : undefined}
        sheet={sheet}
        showCloseButton={false}
        layerStyle={{ direction: direction() }}
        class={`${sheet ? "max-w-lg p-4" : "max-w-2xl p-0"} h-[${Math.min(windowSize().height * 0.85, 640)}px] gap-0 overflow-hidden`}
      >
        {panel()}
        <View
          testID={props.testID ? `${props.testID}-close` : undefined}
          role="button"
          accessibilityLabel={t("dialog.common.actions.close")}
          class="absolute top-2.5 end-2.5 z-10 size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:text-foreground"
          onPress={() => props.onOpenChange(false)}
        >
          <Icon name="close" class="size-4" />
        </View>
      </DialogContent>
    </Dialog>
  );
}
