import { signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { MobileOverlayPanel } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel";
import { panelFooterLabel, panelRows, panelSearchPlaceholder, panelTitle } from "../../src/ui/mobile-overlay-panel/mobile-overlay-panel.states";
import { MobileSheetRow, MobileSheetSearch } from "../../src/ui/mobile-sheet-list/mobile-sheet-list";
import { probe } from "../probe";

export function MobileOverlayPanelFixture() {
  const open = signal(true);
  const query = signal("");
  const closed = probe("close");
  return (
    <View testID="fixture" class="w-[1280px] h-[800px] bg-background antialiased">
      <View testID="reopen" role="button" accessibilityLabel="Open panel" onPress={() => open.set(true)} class="h-8 w-40" />
      <MobileOverlayPanel
        open={open()}
        title={panelTitle}
        onClose={() => {
          closed();
          open.set(false);
        }}
        subheader={<MobileSheetSearch value={query()} onChange={(next) => query.set(next)} placeholder={panelSearchPlaceholder} />}
        footer={<Button variant="outline" size="sm" class="w-full" label={panelFooterLabel} onPress={probe("footer")} />}
      >
        {panelRows.map((row) => (
          <MobileSheetRow testID={row.id} label={row.label} meta={row.meta} selected={row.selected} onPress={probe(`press:${row.id}`)} />
        ))}
      </MobileOverlayPanel>
    </View>
  );
}
