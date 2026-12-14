import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { SourceBoardAcrossNote } from "../../src/ui/source-board-across-note";
import { acrossNoteLocale, acrossNoteProviderLabels, sourceBoardAcrossNoteStates } from "../../src/ui/source-board-across-note.states";
import { probe } from "../probe";

export function SourceBoardAcrossNoteFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(acrossNoteLocale);

  return () => locale() === acrossNoteLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background px-4 pt-4 pb-[360px] text-foreground antialiased">
      {sourceBoardAcrossNoteStates.map(({ id, width, direction, props }) => (
        <View
          testID={`${id}-frame`}
          class="min-h-7"
          style={{ width, direction }}
          onPress={props.leftOut.length === 0 ? probe(`${id}-frame`) : undefined}
        >
          <SourceBoardAcrossNote
            {...props}
            providerLabels={acrossNoteProviderLabels}
            testID={id}
            onOpenChange={(open) => probe(`${id}:${open ? "open" : "close"}`)()}
          />
        </View>
      ))}
    </View>
  ) : null;
}
