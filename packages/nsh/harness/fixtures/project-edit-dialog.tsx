import { cleanup, computed, effect, host, keymap, platform, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { direction, locale, showLocale, t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { ProjectEditDialog } from "../../src/ui/project-edit-dialog";
import { projectEditDialogState } from "../../src/ui/project-edit-dialog.states";
import { setupWith } from "../../src/ui/projects-page.states";
import { probe } from "../probe";

export function ProjectEditDialogFixture() {
  const state = projectEditDialogState(String(host.params.state ?? host.params.unit ?? ""));
  const { id, props } = state;
  const open = signal(props.open);
  const destination = signal<string | null>(null);
  const live = host.params.projects === "live";
  const projects = signal(props.project ? [props.project, { id: "project-edit-other", path: "/workspace/other", label: "Other" }] : []);
  const edited = computed(() => projects().find((project) => project.id === props.project?.id) ?? null);
  const rename = (renamed: string | undefined, label: string) => {
    projects.update((previous) => previous.map((project) => ({ ...project, label: project.id === renamed ? label : project.label })));
    probe(`${id}:renamed:${label}`)();
  };
  if (live) {
    const nativeFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      probe(`${id}:request:${String(input instanceof Request ? input.url : input).split("/").at(-1)}`)();
      return new Response(JSON.stringify(setupWith(["echo one", "echo two"])), { status: 200, headers: { "Content-Type": "application/json" } });
    };
    cleanup(() => { globalThis.fetch = nativeFetch; });
    effect(() => {
      const other = keymap.bind("mod+shift+o", () => rename("project-edit-other", "Other far"), { when: "always", overFocused: true });
      const own = keymap.bind("mod+shift+u", () => rename(props.project?.id, "Atlas far"), { when: "always", overFocused: true });
      return () => {
        other();
        own();
      };
    });
  }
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
          open={live ? open() && edited() !== null : open()}
          project={live ? edited() : props.project}
          onOpenChange={(next) => {
            probe(`${id}:open:${next}`)();
            open.set(next);
          }}
          onSave={(data, projectId) => {
            probe(`${id}:save:${JSON.stringify(data)}`)();
            probe(`${id}:saved-project:${projectId}`)();
          }}
        />
      ) : null}
    </View>
  );
}
