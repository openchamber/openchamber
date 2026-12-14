import { computed, View } from "nsh";
import type { JSX } from "nsh";

import { formatArtifactSize } from "@/components/views/files/previews/artifactMeta";
import { getFileExtension } from "@/lib/toolHelpers";

import { t } from "../lib/i18n";
import { ArtifactMetaBar } from "./artifact-meta-bar";
import { ContentState } from "./content-state";
import { FileTypeIcon } from "./file-type-icon";

export type BinaryArtifactProps = {
  name: string;
  path: string;
  sizeBytes: number | null;
  download?: JSX.Element;
  description?: string;
  testID?: string;
};

export function BinaryArtifact(props: BinaryArtifactProps) {
  const extension = computed(() => getFileExtension(props.path).toUpperCase());
  return (
    <View testID={props.testID} class="flex h-full min-h-0 flex-col">
      <ArtifactMetaBar
        testID={props.testID ? `${props.testID}-meta` : undefined}
        class="flex-row"
        items={[extension(), formatArtifactSize(props.sizeBytes)]}
      />
      <ContentState
        testID={props.testID ? `${props.testID}-content` : undefined}
        icon={<FileTypeIcon filePath={props.path} class="size-10" />}
        title={props.name}
        description={props.description ?? (extension()
          ? t("filesView.artifact.binary.descriptionWithType", { extension: extension() })
          : t("filesView.artifact.binary.description"))}
        actions={props.download}
      />
    </View>
  );
}
