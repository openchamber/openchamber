import type { ImageProps, JSX } from "nsh";

import { useOptionalThemeSystem } from "@/contexts/useThemeSystem";
import type { ProjectEntry } from "@/lib/api/types";
import { PROJECT_ICON_MAP } from "@/lib/projectGlyphs";

import { ProjectIconImage } from "../ported/lib/project-icon-image";
import { useHook } from "../state/hooks/use-hook";
import type { IconName } from "./icons";

export const projectGlyph = (icon: string | null | undefined): IconName | null => (icon ? PROJECT_ICON_MAP[icon] ?? null : null);

export type ProjectPictureProps = {
  project: Pick<ProjectEntry, "id" | "iconImage">;
  class?: string;
  fallback?: JSX.Element;
  onError?: ImageProps["onError"];
};

export function ProjectPicture(props: ProjectPictureProps) {
  const theme = useHook(() => useOptionalThemeSystem()?.currentTheme);
  return (
    <ProjectIconImage
      project={props.project}
      options={{ themeVariant: theme()?.metadata.variant, iconColor: theme()?.colors.surface.foreground }}
      className={props.class ?? "size-full object-contain"}
      fallback={props.fallback}
      onError={props.onError}
    />
  );
}
