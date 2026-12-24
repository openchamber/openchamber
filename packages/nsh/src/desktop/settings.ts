import { Storage } from "nsh";
import { z } from "zod";

const PREFIX = "openchamber.desktop.";

export type DesktopSettingKey =
  | "keepAwake"
  | "keepAwakeMode"
  | "minimizeToTray"
  | "miniChatShortcut"
  | "quakeMode"
  | "quakeShortcut"
  | "quakeHeight";

export async function readFlag(key: DesktopSettingKey): Promise<boolean> {
  return (await Storage.getItem(PREFIX + key)) === "true";
}

export async function writeFlag(key: DesktopSettingKey, value: boolean): Promise<boolean> {
  await Storage.setItem(PREFIX + key, value ? "true" : "false");
  return value;
}

export async function readText(key: DesktopSettingKey): Promise<string | null> {
  return Storage.getItem(PREFIX + key);
}

export async function writeText(key: DesktopSettingKey, value: string | null): Promise<string | null> {
  if (value === null) await Storage.removeItem(PREFIX + key);
  else await Storage.setItem(PREFIX + key, value);
  return value;
}

export async function readNumber(key: DesktopSettingKey, fallback: number): Promise<number> {
  const raw = await Storage.getItem(PREFIX + key);
  const parsed = z.coerce.number().refine(Number.isFinite).safeParse(raw);
  return raw !== null && parsed.success ? parsed.data : fallback;
}
