import { View } from "nsh";

import { Button } from "../../src/ui/button";
import { ContentLoadingState, ContentState } from "../../src/ui/content-state";
import { contentLoadingLabel, contentStateBare, contentStateFull } from "../../src/ui/content-state.states";
import { Icon } from "../../src/ui/icon";
import { probe } from "../probe";

export function ContentStateFixture() {
  return (
    <View testID="fixture" class="w-[420px] gap-4 p-4 bg-background text-foreground antialiased">
      <View class="h-[260px] flex-row">
        <ContentState
          testID="full"
          icon={<Icon name="chat-4" class="size-6 text-muted-foreground" />}
          title={contentStateFull.title}
          description={contentStateFull.description}
          actions={
            <>
              <Button testID="full-action" size="sm" label={contentStateFull.action} onPress={probe("action")} />
              <Button testID="full-secondary" size="sm" variant="outline" label={contentStateFull.secondary} />
            </>
          }
        />
      </View>
      <View class="h-[120px] flex-row">
        <ContentState testID="bare" title={contentStateBare.title} />
      </View>
      <View class="h-[120px] flex-row">
        <ContentLoadingState testID="loading" label={contentLoadingLabel} />
      </View>
    </View>
  );
}
