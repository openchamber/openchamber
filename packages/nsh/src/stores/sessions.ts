import { signal, untracked } from "nsh";

export type SessionEntry = { id: string; title: string; updated: number; busy: boolean };

export type SessionListStore = {
  sessions: () => SessionEntry[];
  current: () => string | null;
  select: (id: string) => void;
};

export type SessionsStore = ReturnType<typeof createSessionsStore> & SessionListStore;

const RECENT_TITLES = [
  "Повтор запиту спрацьовує після скасування",
  "Розібратися, чому білд у CI падає на Windows",
  "Sidebar: keep the scroll position when a project collapses and reopens after a reload",
  "Міграція налаштувань на нову схему без втрати старих ключів у профілях користувачів",
  "Лічильник непрочитаних не скидається після відкриття розмови",
  "Add a keyboard shortcut for the command palette",
  "Flaky test in the session list reorder",
  "Explain the relay reconnect backoff",
  "Port the diff viewer to the native shell",
  "Why does the composer lose the draft on reload?",
  "Collapse tool groups by default in long turns",
  "Memory growth after switching sessions",
];

export function createSessionsStore() {
  const sessions = signal<SessionEntry[]>([]);
  const current = signal<string | null>(null);
  return {
    sessions,
    current,
    show(open: { id: string; title: string }, now: number) {
      const others = Array.from({ length: 48 }, (_, i) => ({
        id: `other-${i}`,
        title: RECENT_TITLES[i % RECENT_TITLES.length],
        updated: now - (i + 1) * 47 * 60_000,
        busy: false,
      }));
      sessions.set([{ id: open.id, title: open.title, updated: now, busy: false }, ...others]);
      current.set(open.id);
    },
    setBusy(id: string, busy: boolean) {
      const now = untracked(sessions);
      if (!now.some((entry) => entry.id === id && entry.busy !== busy)) return;
      sessions.set(now.map((entry) => (entry.id === id ? { ...entry, busy } : entry)));
    },
    select(id: string) {
      current.set(id);
    },
  };
}
