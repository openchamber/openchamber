import { t } from "../../lib/i18n";
import { plainToast } from "../../ui/toast";
import type { ActionRow, ActionScope } from "./action-text";

export const createPinAt = (actionScope: () => ActionScope | null) => async ({ messageId, created, kind }: ActionRow, pinned: boolean) => {
  const scope = actionScope();
  if (!scope) return;
  try {
    await scope.actions.setPin(scope.sessionId, scope.directory, { id: messageId, createdAt: created, role: kind === "user" ? "user" : "assistant" }, pinned);
  } catch {
    if (scope.isCurrent()) plainToast.error(t("chat.messageBody.actions.contextPinFailed"));
  }
};
