import { failedSkillLoad } from "@/lib/opencode/skill-load-error";
import { isAmbiguousTransportFailure, isUndeliveredTransportFailure } from "@/lib/relay/transport-error";
import { AgentUnavailableError } from "@/lib/opencode/client";
import { AttachmentPathSaveError } from "@/sync/model-attachment-paths";

import { t } from "../../lib/i18n";
import { toast } from "../../ui/toast";

const SOFT_NETWORK_ERRORS = [
  "timeout", "timed out", "may still be processing", "being processed", "failed to fetch", "networkerror", "network error", "gateway timeout",
];
const TOO_LARGE = ["payload too large", "413", "entity too large"];
const NOT_SENT = ["runtime changed", "returned a web page instead of an api response", "runtime_unavailable"];

const isLostTransport = (error: Error): boolean => (
  [error, error.cause].some((candidate) => isAmbiguousTransportFailure(candidate) || isUndeliveredTransportFailure(candidate))
);

export function sendFailureMessage(error: Error, hasAttachments: boolean): string | null {
  const raw = error.message;
  const text = raw.toLowerCase();
  const says = (phrases: readonly string[]) => phrases.some((phrase) => text.includes(phrase));
  if (says(TOO_LARGE)) return t("chat.chatInput.toast.attachmentsTooLarge");
  if (says(SOFT_NETWORK_ERRORS) || text === "failed to send message") {
    return hasAttachments ? t("chat.chatInput.toast.sendAttachmentsFailed") : null;
  }
  if (isLostTransport(error) || says(NOT_SENT)) return t("chat.chatInput.toast.messageSendFailed");
  const agent = [error, error.cause].find((candidate) => candidate instanceof AgentUnavailableError);
  if (agent) return t("chat.chatInput.toast.agentUnavailable", { agent: agent.agent });
  const skill = failedSkillLoad(error);
  if (skill) return t("chat.chatInput.toast.skillLoadFailed", { skill });
  const unsaved = [error, error.cause].find((candidate) => candidate instanceof AttachmentPathSaveError);
  if (unsaved) return t("chat.chatInput.toast.textModelImageSaveFailed", { files: unsaved.filenames.join(", ") });
  return raw || t("chat.chatInput.toast.messageSendFailed");
}

export function reportSendFailure(error: Error, hasAttachments: boolean): void {
  console.error("Message send failed:", error.message || error);
  const message = sendFailureMessage(error, hasAttachments);
  if (message !== null) toast.error(message);
}

export function lacksModel(model: string | null): boolean {
  if (model !== null) return false;
  toast.error(t("chat.chatInput.toast.noModelSelected"));
  return true;
}
