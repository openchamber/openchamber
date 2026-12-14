import { Storage } from "nsh";
import type { MobileSavedConnection } from "@/apps/mobileConnections";

export const SAVED_CONNECTIONS_KEY = "openchamber.nsh.mobile.connections.v1";

export async function readMobileSavedConnections(): Promise<MobileSavedConnection[]> {
  try {
    const raw = await Storage.getItem(SAVED_CONNECTIONS_KEY);
    const parsed = raw ? (JSON.parse(raw) as MobileSavedConnection[]) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
