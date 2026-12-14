import type { ExtensionWait } from "@/sync/extension-waits";

type Wait = Omit<ExtensionWait, "startedAt" | "sessionID" | "waitId" | "directory"> & { elapsed?: number };

type ExtensionWaitStripState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { sessionId: string | null };
  waits: readonly Wait[];
};

export const extensionWaitStripLocale = "fr";

const timer: Wait = {
  source: "timer", title: "Timer", label: "20 min", extension: "OpenChamber", args: { minutes: 20 },
  elapsed: 390_000, status: "waiting",
};
const script: Wait = {
  source: "script", title: "Script", label: "every 5 minutes", extension: "OpenChamber", args: { minutes: 5 },
  status: "waiting",
};
const deploy: Wait = {
  source: "kit/deploy", title: "Vérification du déploiement", label: "production", extension: "Deploy Kit",
  status: "waiting",
};

export const extensionWaitStripStates: readonly ExtensionWaitStripState[] = [
  { id: "extension-wait-strip-timer", width: 540, direction: "ltr", props: { sessionId: "timer" }, waits: [timer] },
  { id: "extension-wait-strip-timer-due", width: 540, direction: "ltr", props: { sessionId: "timer-due" }, waits: [{ ...timer, elapsed: 1_260_000 }] },
  { id: "extension-wait-strip-timer-unknown", width: 540, direction: "ltr", props: { sessionId: "timer-unknown" }, waits: [{ ...timer, args: undefined }] },
  { id: "extension-wait-strip-timer-waking", width: 540, direction: "ltr", props: { sessionId: "timer-waking" }, waits: [{ ...timer, status: "waking" }] },
  { id: "extension-wait-strip-script", width: 540, direction: "ltr", props: { sessionId: "script" }, waits: [script] },
  { id: "extension-wait-strip-script-unknown", width: 540, direction: "ltr", props: { sessionId: "script-unknown" }, waits: [{ ...script, args: undefined }] },
  { id: "extension-wait-strip-pr", width: 540, direction: "ltr", props: { sessionId: "pr" }, waits: [{ source: "pr", title: "#7", label: null, extension: "OpenChamber", status: "waiting" }] },
  { id: "extension-wait-strip-extension", width: 540, direction: "ltr", props: { sessionId: "extension" }, waits: [deploy] },
  { id: "extension-wait-strip-waking", width: 580, direction: "ltr", props: { sessionId: "waking" }, waits: [timer, { ...deploy, label: null, status: "waking" }] },
  { id: "extension-wait-strip-multiple", width: 540, direction: "ltr", props: { sessionId: "multiple" }, waits: [script, deploy, timer] },
  { id: "extension-wait-strip-narrow", width: 225, direction: "ltr", props: { sessionId: "narrow" }, waits: [{ ...deploy, title: "Vérification du déploiement des services de production dans toutes les régions de secours" }] },
  { id: "extension-wait-strip-rtl", width: 540, direction: "rtl", props: { sessionId: "rtl" }, waits: [{ ...deploy, title: "בדיקת פריסה", label: null }] },
  { id: "extension-wait-strip-no-waits", width: 540, direction: "ltr", props: { sessionId: "no-waits" }, waits: [] },
  { id: "extension-wait-strip-no-session", width: 540, direction: "ltr", props: { sessionId: null }, waits: [] },
];

export function fixtureWaits(now: number): Map<string, readonly ExtensionWait[]> {
  const bySession = new Map<string, readonly ExtensionWait[]>();
  for (const { props: { sessionId }, waits } of extensionWaitStripStates) {
    if (!sessionId || !waits.length) continue;
    bySession.set(sessionId, waits.map(({ elapsed = 0, ...wait }, index) => ({
      ...wait,
      waitId: `${sessionId}-${index}`,
      sessionID: sessionId,
      directory: null,
      startedAt: now - elapsed,
    })));
  }
  return bySession;
}
