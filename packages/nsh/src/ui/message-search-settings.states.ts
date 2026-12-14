import type { MessageSearchServerStatus } from "@/lib/messageSearch";

type SettingsCase = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    messageSearchEnabled: boolean;
    working?: boolean;
  };
  initial: MessageSearchServerStatus | "loading" | "error";
  failDelete?: boolean;
  finishBackfill?: boolean;
};

export const noIndex: MessageSearchServerStatus = { state: "off", sizeBytes: 0, index: null };
export const readyIndex: MessageSearchServerStatus = {
  state: "on",
  sizeBytes: 2_500_000,
  index: {
    backfill: { state: "done", done: 48, total: 48 },
    sessions: 48,
    messages: 540,
    lifecycleComplete: true,
  },
};
const emptyIndex: MessageSearchServerStatus = {
  state: "on",
  sizeBytes: 0,
  index: {
    backfill: { state: "idle", done: 0, total: 0 },
    sessions: 0,
    messages: 0,
    lifecycleComplete: true,
  },
};
const indexing: MessageSearchServerStatus = {
  ...readyIndex,
  index: { backfill: { state: "running", done: 14, total: 48 }, sessions: 14, messages: 180, lifecycleComplete: false },
};
const pausedIndex = { ...noIndex, sizeBytes: 16_400_000 };
const unsupported: MessageSearchServerStatus = { ...noIndex, state: "unsupported" };

function state(
  name: string,
  messageSearchEnabled: boolean,
  initial: SettingsCase["initial"],
  overrides: Partial<Omit<SettingsCase, "id" | "initial">> = {},
): SettingsCase {
  return {
    id: `message-search-settings-${name}`,
    width: 520,
    direction: "ltr",
    locale: "en",
    props: { messageSearchEnabled },
    initial,
    ...overrides,
  };
}

export const messageSearchSettingsStates = [
  state("base", false, noIndex, { width: 440 }),
  state("loading", false, "loading"),
  state("error", true, "error"),
  state("unsupported", false, unsupported),
  state("unsupported-enabled", true, unsupported),
  state("off-with-file", false, pausedIndex),
  state("turning-off", false, readyIndex),
  state("turning-on", true, noIndex),
  state("on-without-index", true, { ...noIndex, state: "on" }),
  state("failed", true, { ...pausedIndex, state: "failed" }),
  state("indexing", true, indexing),
  state("indexing-then-ready", true, indexing, { finishBackfill: true }),
  state("ready", true, readyIndex),
  state("empty-index", true, emptyIndex),
  state("deleting", false, pausedIndex, { props: { messageSearchEnabled: false, working: true } }),
  state("rebuilding", true, readyIndex, { props: { messageSearchEnabled: true, working: true } }),
  state("delete-error", false, pausedIndex, { failDelete: true }),
  state("narrow", true, { ...readyIndex, index: {
    backfill: { state: "done", done: 12345678, total: 12345678 },
    sessions: 12345678,
    messages: 1234567890,
    lifecycleComplete: true,
  } }, { width: 220 }),
  state("rtl", true, readyIndex, { width: 270, direction: "rtl", locale: "ar" }),
];

export function messageSearchSettingsState(id?: string) {
  return messageSearchSettingsStates.find((entry) => entry.id === id) ?? messageSearchSettingsStates[0];
}

export function messageSearchFixtureServer(entry: SettingsCase) {
  let current = entry.initial;
  let reads = 0;
  return {
    read(): Promise<MessageSearchServerStatus> {
      reads += 1;
      if (current === "loading") return new Promise(() => {});
      if (current === "error") return Promise.reject(new Error("Fixture status request failed"));
      if (entry.finishBackfill && reads > 1) current = readyIndex;
      return Promise.resolve(current);
    },
    toggle(enabled: boolean) {
      const sizeBytes = current === "loading" || current === "error" ? 0 : current.sizeBytes;
      current = enabled ? readyIndex : { ...noIndex, sizeBytes };
    },
    remove(enabled: boolean): Promise<MessageSearchServerStatus> {
      if (entry.props.working) return new Promise(() => {});
      if (entry.failDelete) return Promise.reject(new Error("Fixture delete request failed"));
      current = enabled ? emptyIndex : noIndex;
      return Promise.resolve(current);
    },
  };
}
