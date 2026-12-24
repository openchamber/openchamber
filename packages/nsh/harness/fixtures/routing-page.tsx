import { computed, signal, View } from "nsh";

import { reportSettingsSaveState } from "@/lib/persistence";
import { useConfigStore } from "@/stores/useConfigStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { RoutingPage } from "../../src/ui/routing-page";
import type { RoutingAccess } from "../../src/ui/routing-page";
import {
  routingAgents, routingDefaultFallback, routingNoFallback, routingPageStates,
  routingProviders, routingScenarios, routingSeed,
} from "../../src/ui/routing-page.states";
import { probe } from "../probe";

function Frame(props: {
  frame: typeof routingPageStates[number];
  scenario: string;
  lateDefault: boolean;
  cleared: boolean;
}) {
  const load = probe(`${props.frame.id}-load`);
  const saveConfig: RoutingAccess["saveConfig"] = async (config) => {
    probe(`${props.frame.id}-save`)();
    probe(`${props.frame.id}-saved:${JSON.stringify(config)}`)();
    if (props.scenario === "save-error") throw new Error("Fixture rejected the save.");
    if (props.scenario === "saving") await new Promise<void>(() => undefined);
  };
  const seed = routingSeed(props.scenario);
  return (
    <View testID={`${props.frame.id}-frame`} style={{ width: props.frame.width, height: 1400, direction: props.frame.direction }}>
      <RoutingPage
        testID={props.frame.id}
        routing={props.scenario === "loading" ? undefined : { ...seed, config: props.cleared ? routingNoFallback : seed.config, load, saveConfig }}
        defaultFallback={props.lateDefault || props.scenario === "prefilled" ? routingDefaultFallback : null}
      />
    </View>
  );
}

export function RoutingPageFixture() {
  useConfigStore.setState({ providers: routingProviders, agents: routingAgents, providersLoaded: true, agentsLoaded: true });
  const scenario = signal("ready");
  const lateDefault = signal(false);
  const cleared = signal(false);
  const selected = computed(() => [scenario()]);
  const choose = async (next: string) => {
    reportSettingsSaveState("saved");
    lateDefault.set(false);
    cleared.set(false);
    const language = next === "translated" ? "uk" : "en";
    if (locale() !== language) await showLocale(language);
    scenario.set(next);
  };
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="w-[720px] flex-row flex-wrap gap-1">
        {Object.keys(routingScenarios).map((id) => (
          <Button testID={`routing-case-${id}`} size="xs" label={id} onPress={() => void choose(id)} />
        ))}
        <Button testID="routing-default-arrives" size="xs" label="default arrives" onPress={() => lateDefault.set(true)} />
        <Button testID="routing-server-clears-fallback" size="xs" label="server clears fallback" onPress={() => cleared.set(true)} />
      </View>
      <Each of={selected()} key={(id) => id}>
        {(id) => (
          <View testID={`routing-state-${id()}`} class="items-start gap-3">
            {(id() === "ready" ? routingPageStates : routingPageStates.slice(0, 1)).map((frame) => (
              <Frame frame={frame} scenario={id()} lateDefault={lateDefault()} cleared={cleared()} />
            ))}
          </View>
        )}
      </Each>
    </View>
  );
}
