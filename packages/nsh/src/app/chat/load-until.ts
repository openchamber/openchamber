import { toast } from "../../ui/toast";
import { t } from "../../lib/i18n";

type OlderHistory = {
  sessionId: () => string | null;
  waiting: () => boolean;
  hasOlder: () => boolean;
  loadOlder: (sessionId: string) => Promise<void>;
  firstMessageId: () => string | null | undefined;
};
export type MessageLoadOutcome = { found: () => void; missing: () => void; interrupted: () => void };

export const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));

export async function loadOlderUntil(
  history: OlderHistory,
  isShown: () => boolean,
  maxPages: number,
  isCurrent: () => boolean,
): Promise<boolean> {
  const sessionId = history.sessionId();
  for (let pages = 0; isCurrent(); pages += 1) {
    while (!isShown() && history.waiting() && isCurrent()) await nextFrame();
    if (!isCurrent()) return false;
    if (isShown()) return true;
    if (!sessionId || pages >= maxPages || !history.hasOlder()) return false;
    const first = history.firstMessageId();
    try {
      await history.loadOlder(sessionId);
    } catch (error) {
      console.warn("[history] Could not load older messages:", error);
      return false;
    }
    await nextFrame();
    if (history.firstMessageId() === first) return isCurrent() && isShown();
  }
  return false;
}

export function createMessageLoad() {
  let running: { interrupted: () => void } | null = null;
  const interrupt = () => {
    const load = running;
    running = null;
    load?.interrupted();
  };
  const start = (find: (isCurrent: () => boolean) => Promise<boolean>, on: MessageLoadOutcome): (() => void) => {
    interrupt();
    const load = { interrupted: on.interrupted };
    running = load;
    const isCurrent = () => running === load;
    void find(isCurrent).catch(() => false).then((found) => {
      if (!isCurrent()) return;
      running = null;
      if (found) {
        on.found();
        return;
      }
      toast.info(t("chat.messageLink.notFound"));
      on.missing();
    });
    return () => {
      if (running === load) running = null;
    };
  };
  return { start, interrupt, forget: () => { running = null; } };
}
