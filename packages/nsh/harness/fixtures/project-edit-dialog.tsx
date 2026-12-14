import { cleanup, host, platform, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ProjectEditDialog } from "../../src/ui/project-edit-dialog";
import { projectEditDialogState } from "../../src/ui/project-edit-dialog.states";
import { probe } from "../probe";

export function ProjectEditDialogFixture() {
  const state = projectEditDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const { id, props } = state;
  const open = signal(props.open);
  const destination = signal<string | null>(null);
  const unsubscribe = useUIStore.subscribe((next, previous) => {
    const projectId = next.worktreesPageProjectId;
    if (projectId === previous.worktreesPageProjectId) return;
    destination.set(projectId);
    probe(`${id}:worktrees:${projectId}:${open()}`)();
  });
  cleanup(unsubscribe);

  if (locale() !== state.locale) void showLocale(state.locale);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start bg-background text-foreground antialiased" style={{ width: state.width, height: state.height, direction: direction() }}>
      <View accessibilityElementsHidden={open()} class="items-start p-4">
        <Button
          testID={`${id}-trigger`}
          size="sm"
          variant="outline"
          label={t("sessions.sidebar.project.actions.edit")}
          onPress={() => {
            probe(`${id}:trigger`)();
            open.set(true);
          }}
        />
        {destination() ? <Text testID={`${id}-destination`}>{destination()}</Text> : null}
      </View>
      {locale() === state.locale ? (
        <ProjectEditDialog
          testID={id}
          open={open()}
          project={props.project}
          onOpenChange={(next) => {
            probe(`${id}:open:${next}`)();
            open.set(next);
          }}
          onSave={(data) => probe(`${id}:save:${JSON.stringify(data)}`)()}
        />
      ) : null}
    </View>
  );
}
