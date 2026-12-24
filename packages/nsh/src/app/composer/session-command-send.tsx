import { cleanup, signal } from "nsh";

import type { ParsedSlashCommand } from "@/components/chat/composer/submit/slashCommands";
import { useReviewFlowStart } from "@/components/session/useReviewFlowStart";

import type { createLiveDrafts } from "../../chat/live-drafts";
import { useHook } from "../../state/hooks/use-hook";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "../../state/runtime-switch";
import type { ComposerMessage } from "../../ui/composer/Composer";
import { ReviewFlowDialog } from "../../ui/review-flow-dialog";
import type { ComposerPicks } from "./composer-choices";
import { runSessionCommand } from "./session-commands";

function HandoffReview(props: { sessionId: string; directory: string; onClose: () => void }) {
  const flow = useHook(() => useReviewFlowStart(props.sessionId, props.directory, props.onClose));
  return (
    <ReviewFlowDialog testID="composer-review" open onOpenChange={(open) => { if (!open) props.onClose(); }}
      projectDirectory={props.directory || null} submitting={flow().submitting} onConfirm={(execution) => flow().start(execution)} />
  );
}

export function createSessionCommandSend(options: {
  drafts: ReturnType<typeof createLiveDrafts>;
  key: () => string;
  sessionId: () => string | null | undefined;
  directory: () => string;
  picks: (sessionId: string) => ComposerPicks;
  working: () => boolean;
  beforeRun: () => void;
  showDraft: (key: string) => void;
  onRevertMoved: () => void;
}) {
  const { drafts } = options;
  const reviewing = signal<{ sessionId: string; directory: string } | null>(null);
  let mounted = true;
  cleanup(() => { mounted = false; });

  const submit = (sessionId: string, message: ComposerMessage, command: ParsedSlashCommand): "keep-files" | false => {
    const draftKey = options.key();
    const token = drafts.sent(draftKey);
    if (token === null) return false;
    const sameRuntime = captureRuntimeInstance();
    const base = getRuntimeApiBaseUrl();
    const isCurrent = () => mounted && sameRuntime() && getRuntimeApiBaseUrl() === base && options.sessionId() === sessionId;
    const directory = options.directory();
    options.beforeRun();
    void runSessionCommand(command, {
      sessionId,
      directory,
      picks: options.picks(sessionId),
      working: options.working(),
      isCurrent,
      openReview: () => reviewing.set({ sessionId, directory }),
    }).then((ran) => {
      if (!ran) {
        drafts.restore(draftKey, message, token);
        if (isCurrent() && options.key() === draftKey) options.showDraft(draftKey);
      } else if (isCurrent() && (command.name === "undo" || command.name === "redo")) options.onRevertMoved();
    }).finally(() => drafts.settled(draftKey, token));
    return "keep-files";
  };

  const view = () => {
    const reviewed = reviewing();
    return reviewed && reviewed.sessionId === options.sessionId()
      ? <HandoffReview sessionId={reviewed.sessionId} directory={reviewed.directory} onClose={() => reviewing.set(null)} />
      : null;
  };

  return { submit, view, openReview: (sessionId: string, directory: string) => reviewing.set({ sessionId, directory }) };
}
