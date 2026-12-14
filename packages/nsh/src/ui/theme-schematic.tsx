import { Canvas, computed } from "nsh";

import type { Theme } from "@/types/theme";

import { drawThemeSchematic, resolveSchematicColors, schematicSize } from "./theme-schematic-art";

export type ThemeSchematicLayout = "desktop" | "phone";

interface ThemeSchematicProps {
  theme: Theme;
  splitWith?: Theme;
  layout: ThemeSchematicLayout;
  className?: string;
  testID?: string;
}

export function ThemeSchematic(props: ThemeSchematicProps) {
  const colors = computed(() => resolveSchematicColors(props.theme));
  const splitColors = computed(() => {
    const theme = props.splitWith;
    return theme ? resolveSchematicColors(theme) : undefined;
  });
  const aspectRatio = () => {
    const { width, height } = schematicSize(props.layout);
    return width / height;
  };

  return (
    <Canvas
      testID={props.testID}
      class={`overflow-hidden ${props.className ?? ""}`}
      style={{ aspectRatio: aspectRatio() }}
      accessibilityElementsHidden
      draw={(ctx, size) => drawThemeSchematic(ctx, size, props.layout, colors(), splitColors())}
    />
  );
}
