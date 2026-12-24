import { effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { copyTextToClipboard } from "@/lib/clipboard";
import { reportSettingsSaveState } from "@/lib/persistence";
import { formatDiskSize } from "@/lib/spaces/space-disk";
import { resetSpaceModelAccess } from "@/lib/spaces/space-model-offer";
import {
  cleanUpSpaceDisk,
  listSpacePlaces,
  pullSpaceImage,
  readDockerSetupJob,
  readSpaceDisk,
  readSpaceIdleStop,
  readSpacesSwitch,
  setSpaceIdleStop,
  setSpaceMachine,
  setSpacesSwitch,
  startDockerSetup,
} from "@/lib/spaces/spaces-api";
import { refreshSpacesJourney, spacesWithoutProject, useSpacesStore } from "@/lib/spaces/spaces-store";
import { openExternalUrl } from "@/lib/url";
import { useUIStore } from "@/stores/useUIStore";

import { select } from "../../../state/bind";
import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";
import { describeSpaceFailure } from "../../../ui/space-live";
import type { SpacePlacesHost } from "../../../ui/space-places-settings";

const HOST: SpacePlacesHost = {
  listPlaces: listSpacePlaces,
  readDisk: readSpaceDisk,
  cleanUpDisk: cleanUpSpaceDisk,
  pullImage: pullSpaceImage,
  setMachine: setSpaceMachine,
  refreshJourney: refreshSpacesJourney,
  dockerSetup: {
    readDockerSetupJob,
    startDockerSetup: async (action) => {
      try {
        return { job: await startDockerSetup(action) };
      } catch (error) {
        if (!(error instanceof Error)) throw error;
        return { refusal: () => describeSpaceFailure(error) };
      }
    },
    copyTextToClipboard,
    openExternalUrl,
  },
};

export function spacesData(): Accessor<OpenChamberChildSettings> {
  const enabled = select(useUIStore, (state) => state.isolatedSpacesEnabled);
  const journey = select(useSpacesStore, (state) => state.journey);
  const spaces = select(useSpacesStore, (state) => state.journey ? Array.from(state.journey.values()) : null, (left, right) =>
    left === right || (left !== null && right !== null && left.length === right.length && left.every((entry, index) => entry === right[index])));
  const journeyError = signal<Error | null>(null);
  effect(() => {
    if (!enabled()) return;
    let current = true;
    untracked(refreshSpacesJourney).then(
      () => { if (current) journeyError.set(null); },
      (error: Error) => { if (current) journeyError.set(error); },
    );
    return () => { current = false; };
  });
  return () => {
    const known = journey();
    return {
      spaces: {
        readSpacesSwitch,
        setSpacesSwitch,
        readSpaceIdleStop,
        setSpaceIdleStop,
        reportSettingsSaveState,
        formatSpaceFailure: describeSpaceFailure,
        formatSwitchError: describeSpaceFailure,
        refreshSpacesJourney,
        forgetForSwitchOff: () => useSpacesStore.getState().forgetForSwitchOff(),
        resetSpaceModelAccess,
        spacesWithoutProject: known ? spacesWithoutProject(known) : [],
        places: {
          host: HOST,
          spaces: spaces(),
          journeyError: journeyError(),
          failureText: describeSpaceFailure,
          diskSize: formatDiskSize,
        },
      },
    };
  };
}
