import { opencodeClient } from "@/lib/opencode/client";
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model";
import { isFormRequestNotFoundError } from "@/sync/form-request-error";
import { formToolLink, formTurnHold, isWaitingQuestionCall, useRecoverableQuestionsStore } from "@/sync/recoverable-questions";
import { cancelForm, dismissPermission } from "@/sync/session-actions";

type Waiting = {
  sessionId: string;
  directory: string;
  permissions: readonly PermissionRequest[];
  forms: readonly FormRequest[];
};

async function readForm(form: FormRequest, directory: string): Promise<"released" | "question" | "form"> {
  const link = formToolLink(form);
  if (!link) return "form";
  const message = await opencodeClient.getSessionMessage(form.sessionID, link.messageID, directory).catch((error: Error) => {
    console.warn("[composer] the tool call of an open form was not read", error);
    return null;
  });
  if (!message) return "form";
  const parts = { [link.messageID]: message.parts };
  if (formTurnHold(form, parts, useRecoverableQuestionsStore.getState().releasedForms) === "released") return "released";
  return isWaitingQuestionCall(form, parts) ? "question" : "form";
}

export async function dismissWaiting({ sessionId, directory, permissions, forms }: Waiting): Promise<{ dismissed: boolean; deferred: FormRequest[] }> {
  const read = await Promise.all(forms.map(async (form) => ({ form, kind: await readForm(form, directory) })));
  const deferred = read.filter(({ form, kind }) => kind === "question" && form.sessionID === sessionId).map(({ form }) => form);
  const cancelled = read.filter(({ form, kind }) => kind !== "released" && !deferred.includes(form)).map(({ form }) => form);
  await Promise.all([
    ...permissions.map((permission) => dismissPermission(permission.sessionID, permission.id).catch((error: Error) => {
      console.error("[composer] an open permission was not dismissed on send", error);
    })),
    ...cancelled.map((form) => cancelForm(form.sessionID, form.id).catch((error: Error) => {
      if (!isFormRequestNotFoundError(error)) console.error("[composer] an open form was not cancelled on send", error);
    })),
  ]);
  return { dismissed: permissions.length + cancelled.length > 0, deferred };
}
