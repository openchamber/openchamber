import { host, signal, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { PreviewDisplayMenu } from "../../src/ui/preview-display-menu";
import { previewDisplayMenuCases } from "../../src/ui/preview-display-menu.states";
import type { PreviewDisplayMenuState } from "../../src/ui/preview-display-menu.states";
import { probe } from "../probe";

function PreviewCase({ state: { id, width, direction, defaultOpen, settings } }: { state: PreviewDisplayMenuState }) {
  const newest = signal(settings?.referencePreviewNewestFirst);
  const collapse = signal(settings?.referencePreviewCollapseDescription);
  return (
    <View testID={`${id}-frame`} class="h-[100px] items-end" style={{ width, direction }}>
      <PreviewDisplayMenu
        testID={id}
        defaultOpen={defaultOpen}
        referencePreviewNewestFirst={newest()}
        referencePreviewCollapseDescription={collapse()}
        onDisplayChange={(changes) => {
          if (changes.referencePreviewNewestFirst !== undefined) {
            if (settings?.referencePreviewNewestFirst !== undefined) newest.set(changes.referencePreviewNewestFirst);
            probe(`${id}:newest-first:${changes.referencePreviewNewestFirst}`)();
          }
          if (changes.referencePreviewCollapseDescription !== undefined) {
            if (settings?.referencePreviewCollapseDescription !== undefined) collapse.set(changes.referencePreviewCollapseDescription);
            probe(`${id}:collapse-description:${changes.referencePreviewCollapseDescription}`)();
          }
        }}
      />
    </View>
  );
}

export function PreviewDisplayMenuFixture() {
  const states = previewDisplayMenuCases(String(host.params.state ?? ""));
  const language = states[0]?.locale;
  if (language) void showLocale(language);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map((state) => <PreviewCase state={state} />)}
    </View>
  );
}
