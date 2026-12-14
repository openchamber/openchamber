import { host, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { PageAskStatus } from "../../src/ui/page-ask-status";
import { pageAskStatusStates } from "../../src/ui/page-ask-status.states";

type Ask = typeof pageAskStatusStates[number]["ask"];
const summaryOf = (ask: Ask) => ask.kind === "answered" ? ask.summary : undefined;

function LiveStatus() {
  const index = signal(0);
  const override = signal(false);
  const ask = () => pageAskStatusStates[index()].ask;
  return (
    <View class="w-[360px] gap-2 p-4">
      <Button testID="advance-status" label="Next status" onPress={() => index.set((index() + 1) % pageAskStatusStates.length)} />
      <Button testID="toggle-summary" label="Toggle summary" onPress={() => override.set(!override())} />
      <PageAskStatus testID="live-status" ask={ask()} answeredSummary={override() ? "" : summaryOf(ask())} />
    </View>
  );
}

export function PageAskStatusFixture() {
  if (host.params.live === "true") return <LiveStatus />;
  return (
    <View testID="fixture" class="w-[360px] self-start bg-background p-4 antialiased">
      {pageAskStatusStates.map(({ id, ask }) => (
        <View testID={`page-ask-${id}-case`} class={id === "unknown-kind" ? "" : "mt-1"}>
          <PageAskStatus testID={`page-ask-${id}`} class="" ask={ask} answeredSummary={summaryOf(ask)} />
        </View>
      ))}
    </View>
  );
}
