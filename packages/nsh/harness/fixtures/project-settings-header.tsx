import { signal, token, View } from "nsh";

import { ProjectSettingsHeader } from "../../src/ui/project-settings-header";
import type { ProjectIdentityFormState } from "../../src/ui/project-settings-header";
import { FIXTURE_LEGACY_COLORS, FIXTURE_PROJECT_ICONS, projectSettingsHeaderStates } from "../../src/ui/project-settings-header.states";
import type { ProjectSettingsHeaderState } from "../../src/ui/project-settings-header.states";
import { probe } from "../probe";

const resolveProjectColor = (color: string | null | undefined): string | null => {
  if (!color) return null;
  if (color.startsWith("#")) return color;
  return color === "keyword" ? token(FIXTURE_LEGACY_COLORS.keyword) : null;
};

function formFor(state: ProjectSettingsHeaderState): ProjectIdentityFormState {
  const { id, project } = state;
  const name = signal(project.label ?? "");
  const icon = signal<string | null>(project.icon ?? null);
  const color = signal<string | null>(project.color ?? null);
  const background = signal<string | null>(project.iconBackground ?? null);
  return {
    project: { id: project.id, path: project.path, iconImage: null },
    get name() {
      return name();
    },
    setName: (next) => name.set(next),
    get icon() {
      return icon();
    },
    setIcon: (next) => {
      probe(`${id}:icon:${next ?? "none"}`)();
      icon.set(next);
    },
    get color() {
      return color();
    },
    setColor: (next) => {
      probe(`${id}:color:${next ?? "none"}`)();
      color.set(next);
    },
    get iconBackground() {
      return background();
    },
    setIconBackground: (next) => background.set(next),
    effectiveHasImageIcon: false,
    showImagePreview: false,
    hasPendingUploadImageIcon: false,
    pendingUploadIconPreviewUrl: null,
    setPreviewImageFailed: () => undefined,
    currentIconImage: null,
    hasCustomIcon: false,
    hasRemovableImageIcon: false,
    isUploadingIcon: false,
    isDiscoveringIcon: false,
    isRemovingCustomIcon: false,
    handleUploadIcon: (file) => probe(`${id}:upload:${file?.name ?? "none"}`)(),
    handleDiscoverIcon: async () => probe(`${id}:discover`)(),
    handleRemoveImageIcon: probe(`${id}:remove`),
  };
}

function HeaderInState(props: { state: ProjectSettingsHeaderState }) {
  const form = formFor(props.state);
  return (
    <ProjectSettingsHeader
      testID={props.state.id}
      form={form}
      projectIcons={FIXTURE_PROJECT_ICONS}
      resolveProjectColor={resolveProjectColor}
      iconBackgroundForProjectColor={(next) => (next && next.startsWith("#") ? next.toLowerCase() : null)}
    />
  );
}

export function ProjectSettingsHeaderFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {projectSettingsHeaderStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <HeaderInState state={state} />
        </View>
      ))}
    </View>
  );
}
