import { signal, View } from "nsh";

import { HelpDialog } from "../../src/ui/help-dialog/help-dialog";
import { helpProTips, helpShortcutSections } from "../../src/ui/help-dialog/help-dialog.fixture";
import { HELP_FRAME, helpTestIds } from "../../src/ui/help-dialog/help-dialog.states";
import { probe } from "../probe";

export function HelpDialogFixture() {
  const open = signal(true);
  const closed = probe("close");
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={HELP_FRAME}>
      <HelpDialog
        open={open()}
        onOpenChange={(next) => {
          open.set(next);
          if (!next) closed();
        }}
        sections={helpShortcutSections}
        tips={helpProTips}
        testIDs={helpTestIds}
      />
    </View>
  );
}
