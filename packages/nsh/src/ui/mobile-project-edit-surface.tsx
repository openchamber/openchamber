import { effect, Image, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { COLOR_PRESETS, isHexColor } from "@/lib/colorPresets";
import { normalizePath } from "@/lib/pathNormalization";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import type { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import type { WorktreeMetadata } from "@/types/worktree";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { tokenTextClass } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { Input } from "./input/input";
import { MobileDeleteWorktreeDialog } from "./mobile-delete-worktree-dialog";
import { MobileFullscreenSurface } from "./mobile-fullscreen-surface";
import { ProjectPicture } from "./project-picture";
import { ScrollableOverlay } from "./scrollable-overlay";
import { SpaceRowHost } from "./space-row-host";
import { toast } from "./toast";
import { TooltipContent } from "./tooltip";

type ProjectsState = ReturnType<typeof useProjectsStore.getState>;

export type MobileEditableProject = {
  id: string;
  label: string;
  path: string;
  icon?: string | null;
  color?: string | null;
  iconImage?: { mime: string; updatedAt: number; source: "custom" | "auto" } | null;
  iconBackground?: string | null;
};

export type ProjectIconChoice = { key: string; name: IconName; label: string };

export type MobileProjectEditSurfaceProps = {
  open: boolean;
  project: MobileEditableProject | null;
  onClose: () => void;
  updateProjectMeta?: ProjectsState["updateProjectMeta"];
  discoverProjectIcon?: ProjectsState["discoverProjectIcon"];
  removeProjectIcon?: ProjectsState["removeProjectIcon"];
  projectIconImage?: { source: string | null } | null;
  projectIcons?: readonly ProjectIconChoice[];
  resolvedProjectColor?: string | null;
  isGitRepo?: boolean | null;
  isolatedSpacesEnabled?: boolean;
  projectSpaces?: readonly SpaceEntry[] | null;
  removingWorktreePaths?: ReadonlySet<string>;
  renderDeleteWorktree?: (worktree: WorktreeMetadata, onClose: () => void) => JSX.Element;
  testID?: string;
};

const part = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;
const emptyWorktrees: readonly WorktreeMetadata[] = [];
const swatch = "size-9 shrink-0 items-center justify-center rounded-xl border-2 transition-colors focus-visible:ring-2 focus-visible:ring-ring";
const labelClass = "text-[13.5px] leading-[20px] font-medium text-foreground";
const metaClass = "text-[12.5px] leading-[18px] text-muted-foreground";
const tintClass = (tint: string | null | undefined) => tokenTextClass(tint) ?? (tint ? `text-[color:${tint}]` : "");

function ProjectSwatch(props: {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
  fill?: string;
  icon?: IconName;
  tint?: string | null;
  slash?: boolean;
}) {
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={props.label}
      onPress={props.onPress}
      class={`${swatch} ${props.selected ? "border-foreground" : props.fill ? "border-transparent hover:border-edge" : "border-edge"} ${props.selected && !props.fill && !props.slash ? "bg-surface-elevated" : ""}`}
      style={{ backgroundColor: props.fill }}
    >
      {props.icon ? <Icon name={props.icon} class={`size-4 ${tintClass(props.tint)}`} /> : null}
      {props.slash ? <View class="h-0.5 w-4 rotate-45 rounded-full bg-muted-foreground/40" /> : null}
    </View>
  );
}

function WorktreeRow(props: { worktree: WorktreeMetadata; removing: boolean; onDelete: () => void; testID?: string }) {
  const label = () => props.worktree.branch || props.worktree.label || props.worktree.path;
  return (
    <View testID={props.testID} accessibilityState={{ busy: props.removing }} class={`flex-row items-center gap-2 rounded-2xl border border-edge bg-surface-elevated py-1.5 ps-3 pe-1.5 ${props.removing ? "opacity-60" : ""} transition-colors`}>
      {props.removing
        ? <View accessibilityLabel={t("sessions.sidebar.group.worktreeRemoving")}><Icon name="loader-4" class="size-4 animate-spin text-muted-foreground" /></View>
        : <Icon name="git-branch" class="size-4 text-muted-foreground" />}
      <Text class="min-w-0 flex-1 truncate text-[13.5px] leading-[20px] text-foreground">{label()}</Text>
      {props.removing ? null : (
        <View testID={part(props.testID, "delete")} role="button" accessibilityLabel={t("mobile.projectEdit.deleteWorktreeAria", { label: label() })} onPress={props.onDelete} class="size-9 shrink-0 items-center justify-center rounded-xl text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive focus-visible:ring-2 focus-visible:ring-destructive">
          <Icon name="delete-bin" class="size-4" />
        </View>
      )}
    </View>
  );
}

export function MobileProjectEditSurface(props: MobileProjectEditSurfaceProps) {
  const name = signal(props.project?.label ?? "");
  const icon = signal(props.project?.icon ?? null);
  const color = signal(props.project?.color ?? null);
  const discovering = signal(false);
  const worktreeToDelete = signal<WorktreeMetadata | null>(null);
  const failedImage = signal<string | null>(null);
  const worktrees = select(useSessionUIStore, (state) => {
    const path = normalizePath(props.project?.path);
    return (path ? state.availableWorktreesByProject.get(path) : undefined) ?? emptyWorktrees;
  });

  let lastProject: string | null = null;
  effect(() => {
    const project = props.open ? props.project : null;
    if (project && project.id !== lastProject) {
      name.set(project.label);
      icon.set(project.icon ?? null);
      color.set(project.color ?? null);
    }
    lastProject = project?.id ?? null;
  });

  const save = () => {
    const project = props.project;
    const label = name().trim();
    if (!project || !label) return;
    const selected = color();
    const patch: Parameters<ProjectsState["updateProjectMeta"]>[1] = { label, icon: icon(), color: selected };
    if (selected !== (project.color ?? null)) patch.iconBackground = selected && isHexColor(selected) ? selected.toLowerCase() : null;
    props.updateProjectMeta?.(project.id, patch);
    props.onClose();
  };

  const discover = async () => {
    const project = props.project;
    if (!project || discovering() || !props.discoverProjectIcon) return;
    discovering.set(true);
    try {
      const result = await props.discoverProjectIcon(project.id);
      if (!result.ok) toast.error(result.error || t("projectEditDialog.toast.failedToDiscoverIcon"));
      else if (result.skipped) toast.success(t("projectEditDialog.toast.customIconAlreadySet"));
      else toast.success(t("projectEditDialog.toast.iconDiscovered"));
    } catch {
      toast.error(t("projectEditDialog.toast.failedToDiscoverIcon"));
    } finally {
      discovering.set(false);
    }
  };

  const remove = async () => {
    const project = props.project;
    if (!project || !props.removeProjectIcon) return;
    try {
      const result = await props.removeProjectIcon(project.id);
      if (result.ok) toast.success(t("projectEditDialog.toast.iconRemoved"));
      else toast.error(result.error || t("projectEditDialog.toast.failedToRemoveIcon"));
    } catch {
      toast.error(t("projectEditDialog.toast.failedToRemoveIcon"));
    }
  };

  const tint = () => {
    const value = color();
    if (value && isHexColor(value)) return value;
    return value && value === props.project?.color ? props.resolvedProjectColor ?? null : null;
  };
  const chosenIcon = () => props.projectIcons?.find((option) => option.key === icon())?.name ?? "folder-6";
  const isGitRepo = () => props.isGitRepo ?? worktrees().length > 0;
  const image = () => props.projectIconImage?.source ?? null;

  const content = (project: MobileEditableProject) => (
    <ScrollableOverlay outerClass="h-full" contentClass="gap-6 px-4 pb-8 pt-2" disableHorizontal testID={part(props.testID, "scroll")}>
      <View class="items-center pt-2">
        <View testID={part(props.testID, "preview")} class="size-16 items-center justify-center overflow-hidden rounded-2xl bg-surface-muted text-muted-foreground" style={{ backgroundColor: props.projectIconImage ? project.iconBackground ?? undefined : undefined }}>
          {image() && image() !== failedImage()
            ? <Image testID={part(props.testID, "image")} src={image() ?? ""} class="size-full object-contain" onError={() => failedImage.set(image())} />
            : props.projectIconImage
              ? <ProjectPicture project={project} fallback={<Icon name="folder-6" class="size-7" />} />
              : <Icon name={chosenIcon()} class={`size-7 ${tintClass(tint())}`} />}
        </View>
      </View>
      <View class="flex-col gap-1.5">
        <Text class={labelClass}>{t("projectEditDialog.field.name")}</Text>
        <Input testID={part(props.testID, "name")} label={t("projectEditDialog.field.name")} value={name()} onChange={name.set} placeholder={t("projectEditDialog.field.namePlaceholder")} class="h-11" />
        <Text class={`truncate ${metaClass}`} tooltip={<TooltipContent><Text>{project.path}</Text></TooltipContent>}>{project.path}</Text>
      </View>
      <View class="flex-col gap-2">
        <Text class={labelClass}>{t("projectEditDialog.field.color")}</Text>
        <View class="flex-row flex-wrap gap-2.5">
          <ProjectSwatch testID={part(props.testID, "color-none")} slash label={t("projectEditDialog.option.none")} selected={color() === null} onPress={() => color.set(null)} />
          {COLOR_PRESETS.map((preset, index) => (
            <ProjectSwatch testID={part(props.testID, `color-${index}`)} fill={preset} label={t("settings.projects.appearance.colorSwatchAria", { color: preset })} selected={color() === preset} onPress={() => color.set(preset)} />
          ))}
        </View>
      </View>
      <View class="flex-col gap-2">
        <Text class={labelClass}>{t("projectEditDialog.field.icon")}</Text>
        <View class="flex-row flex-wrap gap-2.5">
          <ProjectSwatch testID={part(props.testID, "icon-none")} label={t("projectEditDialog.option.none")} selected={icon() === null} onPress={() => icon.set(null)} />
          {props.projectIcons?.map((option) => (
            <ProjectSwatch testID={part(props.testID, `icon-${option.key}`)} icon={option.name} tint={tint()} label={option.label} selected={icon() === option.key} onPress={() => icon.set(option.key)} />
          ))}
        </View>
        <View class="flex-row flex-wrap items-center gap-2 pt-1">
          <Button testID={part(props.testID, "discover")} size="sm" variant="outline" disabled={discovering()} onPress={() => void discover()} label={discovering() ? t("projectEditDialog.actions.discovering") : t("projectEditDialog.actions.discoverFavicon")} />
          {props.projectIconImage ? <Button testID={part(props.testID, "remove-image")} size="sm" variant="outline" onPress={() => void remove()} label={t("projectEditDialog.actions.removeProjectIcon")} /> : null}
        </View>
      </View>
      {isGitRepo() ? (
        <View testID={part(props.testID, "worktrees")} class="flex-col gap-2">
          <Text class={labelClass}>{t("mobile.projectEdit.worktreesTitle")}</Text>
          {worktrees().length === 0 ? <Text class={metaClass}>{t("mobile.projectEdit.worktreesEmpty")}</Text> : (
            <View class="flex-col gap-1.5">
              {worktrees().map((worktree, index) => (
                <WorktreeRow testID={part(props.testID, `worktree-${index}`)} worktree={worktree} removing={props.removingWorktreePaths?.has(normalizePath(worktree.path) ?? "") ?? false} onDelete={() => worktreeToDelete.set(worktree)} />
              ))}
            </View>
          )}
        </View>
      ) : null}
      {isGitRepo() && props.isolatedSpacesEnabled ? (
        <View testID={part(props.testID, "spaces")} class="flex-col gap-2">
          <Text class={labelClass}>{t("mobile.projectEdit.spacesTitle")}</Text>
          {props.projectSpaces?.length === 0 ? <Text class={metaClass}>{t("spaces.page.empty")}</Text> : null}
          <Each of={props.projectSpaces ?? []} key={(entry) => entry.id}>{(entry) => <SpaceRowHost entry={entry()} actions="sheet" />}</Each>
        </View>
      ) : null}
    </ScrollableOverlay>
  );

  return (
    <>
      <MobileFullscreenSurface open={props.open} onClose={props.onClose} title={t("projectEditDialog.title")} ariaLabel={t("projectEditDialog.title")} noHeaderBorder trailing={
        <Button testID={part(props.testID, "save")} size="sm" accessibilityLabel={t("projectEditDialog.actions.save")} onPress={save} disabled={!name().trim()}>
          <Icon name="check" class="size-4" />
          <Text>{t("projectEditDialog.actions.save")}</Text>
        </Button>
      }>
        {props.project ? content(props.project) : null}
      </MobileFullscreenSurface>
      {() => {
        const worktree = worktreeToDelete();
        return worktree && props.renderDeleteWorktree ? props.renderDeleteWorktree(worktree, () => worktreeToDelete.set(null)) : null;
      }}
      {props.project && !props.renderDeleteWorktree ? <MobileDeleteWorktreeDialog open={Boolean(worktreeToDelete())} project={{ id: props.project.id, path: props.project.path }} worktree={worktreeToDelete()} onClose={() => worktreeToDelete.set(null)} /> : null}
    </>
  );
}
