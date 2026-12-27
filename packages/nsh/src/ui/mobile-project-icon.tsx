import { computed, Image, signal, View } from "nsh";

import { resolveProjectColor } from "@/lib/projectGlyphs";

import { cx } from "./class-names";
import type { IconName } from "./icons";
import { projectGlyph, ProjectPicture } from "./project-picture";
import { StateIcon } from "./state-icon";

type MobileProjectIconProject = {
  id: string;
  icon?: string | null;
  color?: string | null;
  iconImage?: { mime: string; updatedAt: number; source: "custom" | "auto" } | null;
  iconBackground?: string | null;
};

export type MobileProjectIconProps = {
  project: MobileProjectIconProject;
  size?: "xs" | "md";
  iconName?: IconName | null;
  iconColor?: string | null;
  iconImageUrl?: string | null;
  testID?: string;
};

export function resolveMobileProjectIconTint(projectColor: string | null | undefined, iconColor: string | null | undefined) {
  return iconColor ?? resolveProjectColor(projectColor) ?? null;
}

type ImageSource = { url: string; id: string; version: number };

export function MobileProjectIcon(props: MobileProjectIconProps) {
  const source = computed<ImageSource | null>((previous) => {
    const { id, iconImage } = props.project;
    const url = props.iconImageUrl;
    if (!url || !id || !iconImage || !(iconImage.updatedAt > 0)) return null;
    const version = iconImage.updatedAt;
    if (previous?.url === url && previous.id === id && previous.version === version) return previous;
    return { url, id, version };
  });
  const failed = signal<ImageSource | null>(null);
  const background = () => ({ backgroundColor: props.project.iconBackground || undefined });
  const partId = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  const content = (medium: boolean) => {
    const image = source();
    if (image && image !== failed()) {
      return (
        <Image
          testID={partId("image")}
          src={image.url}
          class="size-full object-contain"
          fadeDuration={0}
          onError={() => {
            if (source() === image) failed.set(image);
          }}
        />
      );
    }

    const tint = resolveMobileProjectIconTint(props.project.color, props.iconColor);
    const size = medium ? "size-5" : "size-3.5";
    const glyph = (
      <StateIcon
        testID={partId("glyph")}
        name={props.iconName ?? projectGlyph(props.project.icon) ?? "folder-6"}
        color={tint}
        class={cx(size, !tint && "text-muted-foreground")}
      />
    );
    return props.project.iconImage && !props.iconImageUrl ? <ProjectPicture project={props.project} fallback={glyph} /> : glyph;
  };

  return () => (props.size ?? "md") === "md" ? (
    <View testID={props.testID} accessibilityElementsHidden class="size-6 shrink-0 items-center justify-center">
      {props.project.iconImage ? (
        <View
          testID={partId("tile")}
          class="size-6 items-center justify-center overflow-hidden rounded-[7px]"
          style={background()}
        >
          {content(true)}
        </View>
      ) : content(true)}
    </View>
  ) : (
    <View
      testID={props.testID}
      accessibilityElementsHidden
      class="size-3.5 shrink-0 items-center justify-center overflow-hidden rounded-[3px]"
      style={props.project.iconImage ? background() : undefined}
    >
      {content(false)}
    </View>
  );
}
