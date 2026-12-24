import { View } from "nsh";

import { template } from "../../src/lib/i18n";
import { draftTitleLabel, renderDraftTitle } from "../../src/ui/composer-draft-title";
import { composerDraftTitleKeys, composerDraftTitleStates } from "../../src/ui/composer-draft-title.states";

export function ComposerDraftTitleFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 antialiased">
      {composerDraftTitleStates.map((state) => {
        const { id, width, direction, projectLabel } = state;
        const heading = "key" in state.template ? template(composerDraftTitleKeys[state.template.key]) : state.template.text;
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <View testID={id} role="header" accessibilityLevel={1} accessibilityLabel={draftTitleLabel(heading, projectLabel)} class="text-center text-[30px] leading-[36px] font-normal tracking-[-0.75px] text-foreground">
              {renderDraftTitle(heading, projectLabel, { testID: id })}
            </View>
          </View>
        );
      })}
    </View>
  );
}
