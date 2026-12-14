import { host, View } from "nsh";

import { JsonSummaryView } from "../../src/ui/json-summary-view";
import { jsonSummaryViewStates } from "../../src/ui/json-summary-view.states";
import { probe } from "../probe";

const openChatLink = (url: string) => probe(`open:${url}`)();

export function JsonSummaryViewFixture() {
  const states = jsonSummaryViewStates.filter(({ id }) => !host.params.case || id === host.params.case);
  return (
    <View testID="fixture" class="self-start shrink-0 w-[1046px] grid grid-cols-3 items-start gap-3 bg-background p-4 text-foreground antialiased">
      {states.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="justify-self-start" style={{ width, direction }}>
          <JsonSummaryView testID={id} {...props} openChatLink={openChatLink} />
        </View>
      ))}
    </View>
  );
}
