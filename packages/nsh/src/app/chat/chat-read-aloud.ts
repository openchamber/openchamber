import { effect, untracked } from "nsh";

import { useAutoReadAloud } from "@/hooks/useAutoReadAloud";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";

import type { Row } from "../../chat/rows";
import { createReadAloud } from "../../lib/voice/read-aloud";
import { memo, select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";

type AnswerRow = Extract<Row, { kind: "footer" }>;
type Scope = { isCurrent: () => boolean };

type Host<S extends Scope> = {
  sessionId: () => string | null | undefined;
  directory: () => string | null | undefined;
  rows: () => readonly Row[];
  lastMessageId: () => string | undefined;
  loaded: () => boolean;
  working: () => boolean;
  scope: () => S | null;
  readText: (scope: S, row: AnswerRow) => Promise<string>;
};

const isAnswer = (row: Row): row is AnswerRow => row.kind === "footer" && row.hasText && row.error === null;

export function createChatReadAloud<S extends Scope>(host: Host<S>, readAloud = createReadAloud()) {
  const auto = select(useConfigStore, (state) => state.autoReadAloudEnabled);

  const read = async (row: AnswerRow, canStart?: () => boolean) => {
    const scope = untracked(host.scope);
    if (!scope) return;
    const text = await host.readText(scope, row);
    if (!text.trim() || !scope.isCurrent() || canStart?.() === false) return;
    await readAloud.play(row.messageId, text, { canStart: () => scope.isCurrent() && canStart?.() !== false });
  };
  const toggle = (row: AnswerRow) => {
    if (untracked(() => readAloud.isReading(row.messageId))) readAloud.stop(row.messageId);
    else void read(row).catch(() => undefined);
  };

  effect(() => {
    host.sessionId();
    return () => untracked(readAloud.stopOwn);
  });

  if (readAloud.available) {
    const answers = memo(() => host.rows().filter(isAnswer));
    const latest = memo(() => {
      const last = answers().at(-1);
      return last && last.messageId === host.lastMessageId() ? last : null;
    });
    const heard = new Set<string>();
    let heardIn = "";
    const sessionKey = () => JSON.stringify([getRuntimeKey(), host.directory() ?? null, host.sessionId() ?? null]);
    useHook(() => {
      const key = sessionKey();
      if (heardIn !== key) {
        heardIn = key;
        heard.clear();
      }
      const reply = latest();
      for (const row of answers().slice(0, -1)) heard.add(row.messageId);
      const older = new Set(heard);
      useAutoReadAloud({
        sessionKey: key,
        ready: host.loaded(),
        sessionIsActive: host.working(),
        reply: reply && { messageId: reply.messageId, text: "" },
        history: [],
        olderCompletedReplyIds: older,
        enabled: auto(),
        play: (_text, options) => reply ? read(reply, options?.canStart) : Promise.resolve(),
      });
    });
  }

  return (row: AnswerRow) => readAloud.enabled() && row.hasText
    ? { playing: readAloud.isReading(row.messageId), toggle: () => toggle(row) }
    : undefined;
}
