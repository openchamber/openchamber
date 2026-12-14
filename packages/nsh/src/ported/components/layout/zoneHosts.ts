import type { Bounds } from "nsh";
import { create } from "zustand";

import type { ContextZone } from "@/lib/workspace/zones";

type ZoneBounds = Record<ContextZone, Bounds | null>;

type ZoneHostsState = {
  body: ZoneBounds;
  headerSlot: ZoneBounds;
};

const EMPTY = { left: null, right: null, bottom: null } satisfies ZoneBounds;

export const useZoneHostsStore = create<ZoneHostsState>(() => ({
  body: EMPTY,
  headerSlot: EMPTY,
}));

function sameBounds(left: Bounds | null, right: Bounds | null): boolean {
  return left === right || (
    left !== null && right !== null &&
    left.origin.x === right.origin.x && left.origin.y === right.origin.y &&
    left.size.width === right.size.width && left.size.height === right.size.height
  );
}

function setBounds(key: keyof ZoneHostsState, zone: ContextZone, bounds: Bounds | null): void {
  const current = useZoneHostsStore.getState()[key];
  if (sameBounds(current[zone], bounds)) return;
  useZoneHostsStore.setState({ [key]: { ...current, [zone]: bounds } });
}

export const setZoneBody = (zone: ContextZone, bounds: Bounds | null): void => setBounds("body", zone, bounds);
export const setZoneHeaderSlot = (zone: ContextZone, bounds: Bounds | null): void => setBounds("headerSlot", zone, bounds);
