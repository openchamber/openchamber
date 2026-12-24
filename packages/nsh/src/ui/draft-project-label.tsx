import { Image, signal, Text, View } from "nsh";
import type { ImageAsset, JSX } from "nsh";

import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";
import { splitRelativePath } from "@/components/ui/commandPaletteMatches";
import { resolveProjectColor } from "@/lib/projectGlyphs";
import type { Theme } from "@/types/theme";

import { icons } from "./icons";
import type { IconName } from "./icon";
import { projectGlyph, ProjectPicture } from "./project-picture";

export type ProjectIconProps = {
  project: DraftTargetProject;
  theme?: Theme;
  projectIconName?: IconName | null;
  projectIconColor?: string | null;
  projectIconImageSrc?: string | ImageAsset | null;
  glyphClass?: string;
  testID?: string;
};

export type ProjectLabelProps = ProjectIconProps & {
  labelClassName?: string;
  fitLabel?: string;
  projectDisplayLabel?: string;
};

const ICON_SIZE = "size-3.5 shrink-0";

export function ProjectIcon(props: ProjectIconProps) {
  const fallback = () => {
    const { project, projectIconName, projectIconColor } = props;
    const chat = project.kind === "chat";
    const preset = project.icon ? projectIconName ?? projectGlyph(project.icon) : null;
    const name = chat ? "chat-4" : preset ?? "folder";
    const color = chat ? undefined : projectIconColor ?? resolveProjectColor(project.color) ?? undefined;
    return (
      <Image
        testID={project.iconImage ? undefined : props.testID}
        src={icons[name]}
        accessibilityElementsHidden
        class={`${props.glyphClass ?? ICON_SIZE} ${color ? "" : chat || !preset ? "tint-current text-muted-foreground" : "tint-current"}`}
        style={color ? { tintColor: color } : undefined}
      />
    );
  };

  return () => {
    const { project, projectIconImageSrc } = props;
    if (!project.iconImage) return fallback();
    const src = project.id && project.iconImage.updatedAt > 0 ? projectIconImageSrc : null;
    return (
      <View
        testID={props.testID}
        accessibilityElementsHidden
        class={`relative flex-row items-center justify-center overflow-hidden rounded-[3px] ${ICON_SIZE}`}
        style={{ backgroundColor: project.iconBackground || undefined }}
      >
        {src ? <UploadedIcon src={src} fallback={fallback} /> : <ProjectPicture project={project} fallback={fallback()} />}
      </View>
    );
  };
}

function UploadedIcon(props: { src: string | ImageAsset; fallback: () => JSX.Element }) {
  const status = signal<"loading" | "ready" | "failed">("loading");
  return (
    <>
      {status() !== "ready" ? props.fallback() : null}
      {status() !== "failed" ? (
        <Image
          src={props.src}
          fadeDuration={0}
          accessibilityElementsHidden
          class={`absolute inset-0 size-full object-contain ${status() === "loading" ? "opacity-0" : ""}`}
          onLoad={() => status.set("ready")}
          onError={() => status.set("failed")}
        />
      ) : null}
    </>
  );
}

export function projectRowText(project: ProjectLabelProps["project"]): string {
  return project.label?.trim() || splitRelativePath(project.path.replace(/\/+$/, "")).name || "/";
}

export function ProjectLabel(props: ProjectLabelProps) {
  const folded = () => props.labelClassName?.split(/\s+/).includes("sr-only") === true;
  const label = () => props.projectDisplayLabel ?? projectRowText(props.project);
  return (
    <View
      testID={props.testID}
      accessibilityLabel={folded() ? label() : undefined}
      class="inline-flex min-w-0 shrink flex-row items-center gap-1.5"
    >
      <ProjectIcon
        project={props.project}
        theme={props.theme}
        projectIconName={props.projectIconName}
        projectIconColor={props.projectIconColor}
        projectIconImageSrc={props.projectIconImageSrc}
        glyphClass={props.glyphClass}
      />
      {folded() ? null : (
        <Text class={`min-w-0 shrink truncate ${props.labelClassName ?? ""}`} style={{ writingDirection: "auto" }}>
          {label()}
        </Text>
      )}
    </View>
  );
}
