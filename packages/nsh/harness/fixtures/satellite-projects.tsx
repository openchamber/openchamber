import { host, platform, signal, View } from "nsh";

import { SatelliteProjects } from "../../src/ui/satellite-projects";
import { beginSatelliteRemoval, satelliteProjectsStates } from "../../src/ui/satellite-projects.states";
import { probe } from "../probe";

export function SatelliteProjectsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-6 bg-background p-4 text-foreground">
      {satelliteProjectsStates.map((state) => {
        const machine = signal(state.machine);
        return (
          <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
            <SatelliteProjects
              testID={state.id}
              machine={machine()}
              onChange={(id, change) => {
                const previous = machine();
                const next = id === previous.id ? change(previous) : null;
                if (next) machine.set(next);
                const removed = next?.satellite.find((project) => project.state === "removing"
                  && previous.satellite.find((prior) => prior.identity === project.identity)?.state !== "removing");
                probe(`${state.id}:onChange:${id}:${removed?.identity ?? "none"}`)();
              }}
              unbindSatelliteProject={(id, identity) => {
                probe(`${state.id}:unbind:${id}:${identity}`)();
                if (state.failUnbind) return Promise.reject(new Error("offline"));
                return Promise.resolve({ satellite: beginSatelliteRemoval(machine(), identity) });
              }}
              browserCanOpen={() => state.id !== "satellite-projects-no-tab"}
              openExternalUrl={(url) => probe(`${state.id}:openExternalUrl:${url}`)()}
            />
          </View>
        );
      })}
    </View>
  );
}
