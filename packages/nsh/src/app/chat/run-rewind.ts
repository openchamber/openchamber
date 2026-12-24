import { computed } from "nsh";

import type { RunRewind } from "../../chat/RunActions";
import { t } from "../../lib/i18n";
import { plainToast } from "../../ui/toast";
import type { ChatData } from "./chat-data";

type ForkScope = {
  sessionId: string;
  directory: string;
  actions: Pick<NonNullable<ChatData["messageActions"]>, "fork">;
  isCurrent: () => boolean;
};

export function createForkAt(actionScope: () => ForkScope | null, openSession: (sessionId: string, directory: string) => void) {
  let pending = false;
  return async (messageId: string, after: boolean) => {
    const scope = actionScope();
    if (!scope || pending) return;
    pending = true;
    try {
      const fork = await scope.actions.fork(scope.sessionId, messageId, scope.directory, after, scope.isCurrent);
      if (fork && scope.isCurrent()) openSession(fork.id, fork.directory || scope.directory);
    } catch {
      if (scope.isCurrent()) plainToast.error(t("chat.chatInput.toast.forkFailed"));
    } finally {
      pending = false;
    }
  };
}

export function createRunRewind(input: {
  allowed: () => boolean;
  canRevert: boolean;
  revertTo: (messageId: string, files: boolean) => void;
  forkAt: (messageId: string, after: boolean) => void;
}) {
  const allowed = computed(input.allowed);
  return computed<RunRewind | undefined>(() => allowed() ? {
    revert: input.canRevert ? input.revertTo : undefined,
    fork: (messageId) => input.forkAt(messageId, false),
  } : undefined);
}
