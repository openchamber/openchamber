import type { GuestStatusControl } from "@openchamber/sdk";
import { host, signal, View } from "nsh";

import { StatusHeaderControls } from "../../src/ui/status-header-controls";
import { statusHeaderControlsStates } from "../../src/ui/status-header-controls.states";
import { probe } from "../probe";

export function StatusHeaderControlsFixture() {
  const state = statusHeaderControlsStates.find(state => state.id === host.params.case) ?? statusHeaderControlsStates[0];
  const controls = signal<GuestStatusControl[]>(state.controls);
  function activate(...args: [string, string?]) {
    probe(JSON.stringify(args))();
    const [id, value] = args;
    if (value !== undefined) {
      controls.set(controls().map(control => control.id === id && control.kind === "select" ? { ...control, value } : control));
    }
  }
  return (
    <View testID="fixture" class="w-[360px] h-[280px] px-6 py-14 bg-background text-foreground antialiased">
      <View class={state.layout === "inline" ? "flex-row items-center gap-1" : "items-stretch"}>
        <StatusHeaderControls testID={state.id} controls={controls()} touch={state.touch} layout={state.layout} onActivate={activate} />
      </View>
    </View>
  );
}
