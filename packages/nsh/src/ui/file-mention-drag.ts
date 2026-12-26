import { cleanup, untracked } from "nsh";

export type Measurable = {
  measure: () => Promise<{ pagePosition: { x: number; y: number }; bounds: { size: { width: number; height: number } } } | null>;
};
export type FileMentionZone = {
  view: () => Measurable | null;
  active: () => boolean;
  setOver: (over: boolean) => void;
  drop: (path: string) => void;
};
export type PlacedMentionZone = { zone: FileMentionZone; left: number; top: number; right: number; bottom: number };

const zones = new Set<FileMentionZone>();

export function registerFileMentionZone(zone: FileMentionZone): void {
  zones.add(zone);
  cleanup(() => zones.delete(zone));
}

const shownZones = () => [...zones].filter((zone) => untracked(zone.active) && zone.view());

export const takesFileMentions = () => shownZones().length > 0;

export async function placeMentionZones(): Promise<PlacedMentionZone[]> {
  const placed = await Promise.all(shownZones().map(async (zone) => {
    const box = await zone.view()?.measure();
    if (!box) return null;
    const { pagePosition: { x, y }, bounds: { size } } = box;
    return { zone, left: x, top: y, right: x + size.width, bottom: y + size.height };
  }));
  return placed.filter((place) => place !== null);
}
