import { View } from "nsh";
import type { RuntimeAPIs } from "@/lib/api/types";

import { label, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { SourceBoardTrackerStatus } from "../../src/ui/source-board-tracker-status";
import { statusStates, trackerStatusFixtures } from "../../src/ui/source-board-tracker-status.states";
import { Toaster } from "../../src/ui/sonner";
import { probe } from "../probe";

function Sample(props: { fixture: (typeof trackerStatusFixtures)[number] }) {
  const { id, item, width, direction, outcome } = props.fixture;
  const tracker: Pick<NonNullable<RuntimeAPIs["trackers"]>, "states" | "updateState"> = {
    states: async (provider, container, instance) => {
      probe(`read:${id}:${provider}:${container}:${instance ?? ""}`)();
      if (outcome === "loading") return new Promise(() => undefined);
      if (outcome === "unavailable") return { connected: false };
      return { connected: true, states: outcome === "empty" ? [] : statusStates };
    },
    updateState: async (provider, request) => {
      probe(`write:${id}:${provider}:${JSON.stringify(request)}`)();
      if (outcome === "writing") return new Promise(() => undefined);
      if (outcome === "refused") return { connected: true, item: null };
      if (outcome === "throws") throw new Error("Workflow could not be saved");
      return { connected: true, item };
    },
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <SourceBoardTrackerStatus testID={id} item={item} tracker={outcome === "no-api" ? undefined : tracker}
        stateUpdate={item.provider !== "read-only"} onChanged={() => probe(`changed:${id}`)()} />
    </View>
  );
}

export function SourceBoardTrackerStatusFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <Button testID="tracker-uk" label={label("uk")} onPress={() => void showLocale("uk")} />
      {trackerStatusFixtures.map((fixture) => <Sample fixture={fixture} />)}
      <Toaster />
    </View>
  );
}
