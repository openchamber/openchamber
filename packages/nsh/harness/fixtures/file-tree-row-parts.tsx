import { host, platform, Text, View } from "nsh";

import { fileTreeRowPaddingLeft } from "@/components/views/files/fileTreeRow";

import { showLocale, t } from "../../src/lib/i18n";
import {
  FileTreeChevron,
  FileTreeFileMarkers,
  FileTreeFolderBadge,
  FileTreeIndentGuides,
  FileTreeRowEnd,
  FileTreeStatusLetter,
} from "../../src/ui/file-tree-row-parts";
import { fileTreeRowPartsStates, statusLabelKey } from "../../src/ui/file-tree-row-parts.states";
import { probe } from "../probe";

const SELECTION = "var(--interactive-selection)";

export function FileTreeRowPartsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale("ar");

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      {fileTreeRowPartsStates.map(({ id, width, direction, depth, name, expanded, selected, end }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View
            testID={id}
            class={`relative h-7 flex-row items-center gap-1.5 rounded-[7px] ${selected ? "bg-interactive-selection text-interactive-selection-foreground" : "text-foreground"}`}
            style={{ paddingStart: Number.parseFloat(fileTreeRowPaddingLeft(depth)) }}
          >
            <FileTreeIndentGuides testID={`${id}-guide`} depth={depth} />
            {expanded !== undefined && <FileTreeChevron testID={`${id}-chevron`} expanded={expanded} />}
            <Text testID={`${id}-name`} class="grow shrink-0 whitespace-nowrap text-start text-[12.5px] leading-[18px]">{name}</Text>
            <FileTreeRowEnd testID={`${id}-end`} className="pe-2" rowFill={selected ? SELECTION : undefined}>
              {end.kind === "markers" && <FileTreeFileMarkers testID={`${id}-markers`} isOpen={end.isOpen} status={end.status} />}
              {end.kind === "badge" && <FileTreeFolderBadge testID={`${id}-badge`} badge={end} />}
              {end.kind === "status" && <FileTreeStatusLetter testID={`${id}-status`} code={end.code} color={end.color} label={t(statusLabelKey)} />}
            </FileTreeRowEnd>
          </View>
        </View>
      ))}
    </View>
  );
}
