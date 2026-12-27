import { cleanup, computed, effect, signal } from "nsh";
import type { Accessor } from "nsh";
import { Data } from "openchamber-native";
import type { PermissionAsk } from "openchamber-native";
import { z } from "zod";

import { dropFormDraft, formDraftScope, loadFormDraft, saveFormDraft } from "@/components/chat/formDrafts";
import { canSavePermission, describeSavePatterns } from "@/components/chat/permissionSummary";
import { formatPathForDisplay } from "@/lib/directoryDisplay";
import { opencodeClient } from "@/lib/opencode/client";
import type { FormRequest, PermissionRequest } from "@/lib/opencode/model";

import { isFormRequestNotFoundError } from "@/sync/form-request-error";

import { livePermissionHints } from "../../chat/contracts/permission";
import { captureRuntimeInstance, getRuntimeKey } from "../../state/runtime-switch";
import { filesystemHome } from "../../sources/filesystem-home";
import { sideForms, sidePermissions as sideAsks } from "../../sources/native-signals";
import { chatActionUnavailable } from "../connection/action-availability";
import { liveSourceCommands } from "../composer/permission-source";
import type { FormCardProps } from "../../ui/form-card";
import type { PermissionCardProps } from "../../ui/permission-card";
import { permissionContentOf } from "../../ui/permission-content";

const metadataSchema = z.string().transform((raw, context) => {
  try {
    const value: unknown = JSON.parse(raw);
    return value;
  } catch {
    context.addIssue({ code: "custom", message: "metadata is not JSON" });
    return z.NEVER;
  }
}).pipe(z.record(z.string(), z.json()));

/** The native request as the card's `PermissionRequest`, the server's shape. */
export function permissionRequestOf(ask: PermissionAsk): PermissionRequest {
  const request: PermissionRequest = { id: ask.id, sessionID: ask.session, action: ask.action, resources: ask.resources };
  if (ask.save.length > 0) request.save = ask.save;
  const metadata = ask.metadata ? metadataSchema.safeParse(ask.metadata).data : undefined;
  if (metadata) request.metadata = metadata;
  if (ask.message) request.message = ask.message;
  if (ask.sourceMessage && ask.sourceCall) request.source = { type: "tool", messageID: ask.sourceMessage, id: ask.sourceCall };
  return request;
}

export type BtwRequestCards = {
  permissions: Accessor<readonly { key: string; props: PermissionCardProps }[]>;
  forms: Accessor<readonly { key: string; props: FormCardProps }[]>;
};

/**
 * The fork's blocking requests, as React's BtwPanel reads them (`useScopedBlockingPermissions`,
 * `useScopedBlockingForms`): its permission requests from the data layer, which follows the fork's
 * (`Data.sidePermissions`), and its open forms from the server's list, read again whenever one of
 * the fork's forms appears or settles (`Data.sideForms`). A failed read keeps the forms already shown.
 */
export function createBtwRequests(sessionId: string, directory: string): BtwRequestCards {
  const shortcutHints = livePermissionHints();
  const offline = chatActionUnavailable;
  const displayPath = (path: string) => formatPathForDisplay(path, filesystemHome()?.home);
  const asks = computed(() => sideAsks().items
    .filter((ask) => ask.session === sessionId)
    .map((ask) => ({ ask, permission: permissionRequestOf(ask) })));
  const sourceCommand = liveSourceCommands(() => asks().map(({ permission }) => permission), () => directory);
  const permissions = () => asks().map(({ ask, permission }) => ({
    key: ask.id,
    props: {
      permission,
      content: { ...permissionContentOf(permission, sourceCommand(permission)), displayPath },
      permissionResponse: {
        isResponding: ask.responding,
        hasResponded: false,
        respond: (reply: "once" | "always" | "reject", note?: string) => {
          void Data.respondPermission(ask.session, ask.id, reply, note).catch((error: unknown) => {
            console.error("[PermissionCard] Failed to respond to permission:", error);
          });
        },
      },
      actions: {
        offline: offline(),
        canSave: canSavePermission(ask.save),
        savePatterns: describeSavePatterns(ask.action, ask.save).map(displayPath),
        shortcutHints: shortcutHints(permission),
      },
    } satisfies PermissionCardProps,
  }));

  const listed = signal<readonly FormRequest[]>([]);
  const runtimeKey = getRuntimeKey();
  const drafts = {
    scope: (form: FormRequest, scopeDirectory: string | undefined) => formDraftScope(form, scopeDirectory, runtimeKey),
    load: loadFormDraft,
    save: saveFormDraft,
    drop: dropFormDraft,
  } satisfies NonNullable<FormCardProps["drafts"]>;
  const currentRuntime = captureRuntimeInstance();
  const settled = new Set<string>();
  let active = true;
  let reading = 0;
  effect(() => {
    sideForms();
    const ticket = ++reading;
    void opencodeClient.listPendingForms({ directories: [directory] })
      .then((all) => {
        if (ticket !== reading || !currentRuntime()) return;
        const own = all.filter((form) => form.sessionID === sessionId);
        const ids = new Set(own.map((form) => form.id));
        for (const id of settled) {
          if (!ids.has(id)) settled.delete(id);
        }
        const next = own.filter((form) => !settled.has(form.id));
        for (const form of listed()) {
          if (!ids.has(form.id)) dropFormDraft(formDraftScope(form, directory, runtimeKey));
        }
        listed.set(next);
      })
      .catch((error: unknown) => console.warn("[btw] the fork's forms were not read", error));
  });
  cleanup(() => {
    active = false;
    reading += 1;
  });
  const settleForm = async (form: FormRequest, respond: () => Promise<boolean>) => {
    if (!currentRuntime()) throw new Error("runtime changed");
    try {
      await respond();
    } catch (error) {
      if (!isFormRequestNotFoundError(error)) throw error;
    }
    if (!currentRuntime()) return;
    dropFormDraft(formDraftScope(form, directory, runtimeKey));
    if (active) {
      settled.add(form.id);
      listed.update((forms) => forms.filter((item) => item.id !== form.id));
    }
  };
  const forms = () => listed().map((form) => ({
    key: form.id,
    props: {
      form,
      keepDraft: true,
      drafts,
      directory,
      offline: offline(),
      replyToForm: async (session: string, formId: string, answer: Parameters<NonNullable<FormCardProps["replyToForm"]>>[2]) => {
        await settleForm(form, () => opencodeClient.replyToForm(session, formId, answer, directory));
      },
      cancelForm: async (session: string, formId: string) => {
        await settleForm(form, () => opencodeClient.cancelForm(session, formId, directory));
      },
    } satisfies FormCardProps,
  }));
  return { permissions, forms };
}
