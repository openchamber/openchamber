import { colorScheme, View } from "nsh";
import type { ImageAsset } from "nsh";

import { FileTypeIcon } from "../../src/ui/file-type-icon";
import { fileTypeIconStates } from "../../src/ui/file-type-icon.states";
import type { FileTypeIconState } from "../../src/ui/file-type-icon.states";
import bun from "./file-type-icon-assets/bun.svg";
import bunLight from "./file-type-icon-assets/bun_light.svg";
import docker from "./file-type-icon-assets/docker.svg";
import markdown from "./file-type-icon-assets/markdown.svg";
import toml from "./file-type-icon-assets/toml.svg";
import tomlLight from "./file-type-icon-assets/toml_light.svg";
import typescript from "./file-type-icon-assets/typescript.svg";

const assets = {
  typescript,
  docker,
  markdown,
  bun,
  bun_light: bunLight,
  toml,
  toml_light: tomlLight,
  typescript_light: typescript,
  docker_light: docker,
  markdown_light: markdown,
} satisfies Record<NonNullable<FileTypeIconState["icon"]["light"]>, ImageAsset>;

const iconFor = (icon: FileTypeIconState["icon"]) => {
  const id = colorScheme() === "light" ? icon.light : icon.dark;
  return id ? assets[id] : undefined;
};

export function FileTypeIconFixture() {
  return () => (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {fileTypeIconStates.map(({ id, width, direction, icon, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <FileTypeIcon testID={id} iconSrc={iconFor(icon)} {...props} />
        </View>
      ))}
    </View>
  );
}
