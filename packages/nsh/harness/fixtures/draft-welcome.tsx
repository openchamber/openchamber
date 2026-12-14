import { View } from "nsh";

import { template } from "../../src/lib/i18n";
import { DraftWelcome } from "../../src/ui/draft-welcome";
import { DRAFT_PROJECT, draftWelcomeStates } from "../../src/ui/draft-welcome.states";
import { probe } from "../probe";

export function DraftWelcomeFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {draftWelcomeStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, height: state.height, direction: state.direction }}>
          <DraftWelcome
            testID={state.id}
            exiting={state.exiting}
            projectLabel={DRAFT_PROJECT.label}
            draftHeading={template("chat.emptyState.leadDraftTitleWithProject")}
            requestPresetSubmit={(text, type) => probe(`${state.id}:preset:${type}:${text}`)()}
          />
        </View>
      ))}
    </View>
  );
}
