import { signal, Text, View } from "nsh";

import { normalizePath } from "@/lib/pathNormalization";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { NewSpaceDialogHost } from "../app/spaces/new-space-dialog-host";
import { Button } from "./button";
import { Icon } from "./icon";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SettingsSection } from "./settings-section";
import { SpaceRowHost } from "./space-row-host";
import { t } from "../lib/i18n";
import { select } from "../state/bind";

export type SpacesViewProps = {
  journey?: ReadonlyMap<string, SpaceEntry> | null;
  errorReason?: string | null;
  testID?: string;
};

const META = "text-[12.5px] leading-[18px]";

export function SpacesView(props: SpacesViewProps) {
  const projectId = select(useUIStore, (state) => state.spacesPageProjectId);
  const projects = select(useProjectsStore, (state) => state.projects);
  const creating = signal(false);
  return () => {
    const project = projects().find((entry) => entry.id === projectId());
    if (!project) return null;
    const projectPath = normalizePath(project.path);
    const journey = () => props.journey ?? null;
    const error = () => props.errorReason ?? null;
    const spaces = () => projectPath === null ? [] : Array.from(journey()?.values() ?? []).filter((entry) => normalizePath(entry.projectDirectory) === projectPath);
    return (
      <View testID={props.testID} class="absolute inset-0 z-10 flex-col bg-background">
        <ScrollableOverlay outerClass="min-h-0 flex-1" class="px-6 py-4" disableHorizontal>
          <View class="mx-auto w-full max-w-[56rem] gap-4">
            <SettingsSection title={t("spaces.page.listTitle")} headerAction={(
              <Button testID={props.testID ? `${props.testID}-new` : undefined} size="sm" onPress={() => creating.set(true)}>
                <Icon name="instance" class="me-1 size-4" />
                <Text>{t("spaces.page.new")}</Text>
              </Button>
            )}>
              {error() !== null ? <Text class={`${META} text-status-error`}>{t("spaces.page.loadFailed", { reason: error() ?? "" })}</Text> : null}
              {journey() === null && error() === null ? <Text class={`${META} text-muted-foreground`}>{t("spaces.page.loading")}</Text> : null}
              {journey() !== null && error() === null && spaces().length === 0 ? <Text class={`${META} text-muted-foreground`}>{t("spaces.page.empty")}</Text> : null}
              <If when={spaces().length > 0}>
                <View class="gap-1"><Each of={spaces()} key={(entry) => entry.id}>{(entry) => <SpaceRowHost entry={entry()} actions="menu" />}</Each></View>
              </If>
            </SettingsSection>
          </View>
        </ScrollableOverlay>
        {creating() ? <NewSpaceDialogHost open onOpenChange={(open: boolean) => { if (!open) creating.set(false); }} project={{ id: project.id, path: project.path }} /> : null}
      </View>
    );
  };
}
