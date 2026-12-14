import { announce, cleanup, effect, platform } from "nsh";

export type Announcer = (message: string) => void;

let announcer: Announcer = announce;

export function setAnnouncer(next: Announcer | null): void {
  announcer = next ?? announce;
}

export function needsAnnouncement(os: string): boolean {
  return os === "ios";
}

export function announcementText(...parts: (string | null | undefined)[]): string {
  return parts.map((part) => part?.trim() ?? "").filter((part) => part !== "").join(" ");
}

const handedOff = new Map<string, number>();

function takeOver(message: string): boolean {
  const waiting = handedOff.get(message) ?? 0;
  if (waiting > 1) handedOff.set(message, waiting - 1);
  else handedOff.delete(message);
  return waiting > 0;
}

function handOff(message: string): void {
  handedOff.set(message, (handedOff.get(message) ?? 0) + 1);
  queueMicrotask(() => handedOff.clear());
}

export function LiveAnnouncement(props: { message: string | null | undefined }) {
  let spoken: string | null = null;
  effect(() => {
    const next = props.message?.trim() || null;
    if (next && next !== spoken && !takeOver(next) && needsAnnouncement(platform.os)) announcer(next);
    spoken = next;
  });
  cleanup(() => {
    if (spoken) handOff(spoken);
  });
  return () => null;
}
