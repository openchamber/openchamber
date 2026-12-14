import { colorScheme, Image } from "nsh";
import type { ImageAsset } from "nsh";

import { fileTypeIconName } from "@/lib/fileTypeIconName";

import { cx } from "./class-names";
import { fileTypeIconAssets } from "./file-type-icon-assets";

const documentIcon = fileTypeIconAssets.document;

export type FileTypeIconSource = string | ImageAsset;

export type FileTypeIconProps = {
  filePath: string;
  extension?: string;
  class?: string;
  iconSrc?: FileTypeIconSource;
  testID?: string;
};

export function fileTypeIconAsset(filePath: string, extension: string | undefined, variant: "light" | "dark"): ImageAsset {
  const name = fileTypeIconName(filePath, { extension, themeVariant: variant });
  const base = name.endsWith("_light") ? name.slice(0, -"_light".length) : name;
  const fallback = variant === "light" ? fileTypeIconAssets.document_light ?? documentIcon : documentIcon;
  return fileTypeIconAssets[name] ?? fileTypeIconAssets[base] ?? fallback;
}

export function FileTypeIcon(props: FileTypeIconProps) {
  const source = () => props.iconSrc
    ?? fileTypeIconAsset(props.filePath, props.extension, colorScheme() === "light" ? "light" : "dark");
  return () => (
    <Image
      testID={props.testID}
      src={source()}
      accessibilityElementsHidden
      class={cx("block h-4 w-4 flex-shrink-0", props.class)}
    />
  );
}
