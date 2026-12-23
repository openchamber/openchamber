import { View } from "nsh";
import type { JSX } from "nsh";

import { getApplyPatchFileEntries } from "@/components/chat/message/parts/applyPatchFileEntries";
import { getRelativePath } from "@/components/chat/message/parts/toolRow/toolPaths";
import { locationOf } from "@/lib/locations/location";
import { isPatchTool, toolDescription } from "@/lib/opencode/tools";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { ApplyPatchFileButtons } from "../ui/apply-patch-file-buttons";
import { toolRowText } from "../ui/tool-row-text";

type Metadata = Parameters<typeof getApplyPatchFileEntries>[0];
type PatchedFile = ReturnType<typeof getApplyPatchFileEntries>[number];
type Input = Parameters<typeof toolDescription>[1];

export function patchedPath(tool: string, input: Input, metadata: Metadata, directory: string): string | null {
  const described = isPatchTool(tool) ? toolDescription(tool, input, metadata) : null;
  return described?.kind === "path" ? getRelativePath(described.value, locationOf(directory).path) : null;
}

export function patchedFiles(tool: string, metadata: Metadata, directory: string): PatchedFile[] | null {
  const entries = isPatchTool(tool) ? getApplyPatchFileEntries(metadata, locationOf(directory).path) : [];
  return entries.length > 1 ? entries : null;
}

export function PatchedFilesLine(props: { lead: JSX.Element; entries: PatchedFile[]; metadata: Metadata; testID: string }) {
  const showFileIcons = select(useUIStore, (ui) => ui.showToolFileIcons);
  return (
    <View class="w-full min-w-0 flex-row flex-wrap items-center gap-x-2 gap-y-0.5">
      <View class="h-5 shrink-0 flex-row items-center gap-1.5">{props.lead}</View>
      <ApplyPatchFileButtons metadata={props.metadata} fileEntries={props.entries} animate={false} textClass={toolRowText()}
        showFileIcons={showFileIcons()} openDiffLabel={t("chat.toolPart.openFileDiff")} testID={props.testID} />
    </View>
  );
}
