import { openUrl } from "../../host/open-url";
import { translateUi } from "../../lib/i18n/ui-translate";
import { cleanup, computed, effect, signal, untracked } from "nsh";
import { dropFormDraft, formDraftScope, loadFormDraft, saveFormDraft } from "@/components/chat/formDrafts";
import { opencodeClient } from "@/lib/opencode/client";
import { GLOBAL_EVENT_DIRECTORY, syncEventSessionID } from "@/lib/opencode/events";
import type { FormRequest, Part, PermissionRequest } from "@/lib/opencode/model";
import { readWebSearchConsent } from "@/lib/opencode/websearch";
import { createEventPipeline } from "@/sync/event-pipeline";
import { agentUnavailableFrom, connectionLostMessage, isFormRequestNotFoundError } from "@/sync/form-request-error";
import { applyRecoverableQuestionEvents, DEFERRED_ANSWER_LEAD_IN, deferredAnswerMetadata, deriveRecoveredQuestions, noteLocalFormCancelled, noteLocalFormReplied, noteQuestionFormSnapshot, readLiveForms, resetRecoverableQuestions, submitRecoveredAnswer, useRecoverableQuestionsStore } from "@/sync/recoverable-questions";
import { revealWaitingPage, watchRequestReveal } from "@/sync/request-reveal";
import { useSelectionStore } from "@/sync/selection-store";
import { t } from "../../lib/i18n";
import { sessionOfNativeRow } from "../../ported/components/session/sidebar/nativeSidebarLists";
import { isBtwSession } from "@/lib/sessionBtwMetadata";
import { areRequestArraysReferentiallyEqual, collectScopedBlockingRequests, computeSendDismissableSubtreeIds, computeSubtreeIds } from "@/sync/scoped-blocking-requests";
import { LOCATION_SCOPED_FORM_SESSION_ID as globalId } from "@/sync/location-scoped-forms";
import { chatActionUnavailable } from "../connection/action-availability";
import { sessions } from "../../sources/desktop-data";
import { memo, select } from "../../state/bind";
import { descendantSessionsOf, sessionRecord, subscribeSessionRecords } from "../../state/session-records";
import { captureRuntimeInstance, getRuntimeApiBaseUrl, getRuntimeKey } from "../../state/runtime-switch";
import type { FormDockProps } from "../../ui/form-dock";
import { openForms } from "./open-forms";

const byId = (a: FormRequest, b: FormRequest) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
const drafts = { scope: formDraftScope, load: loadFormDraft, save: saveFormDraft, drop: dropFormDraft };
let runtime = "";

export const formFailureOf: NonNullable<FormDockProps["failureOf"]> = (error, operation, recovered) => {
  if (!recovered && isFormRequestNotFoundError(error)) return { kind: "missing" };
  const agent = operation === "reply" && agentUnavailableFrom(error);
  const title = agent ? t("chat.chatInput.toast.agentUnavailable", { agent }) : connectionLostMessage(error, translateUi);
  return title ? { kind: "toast", title } : null;
};

type Dock = Omit<FormDockProps, "sessionId" | "directory" | "hidden">;

// A child may have a pending model or effort selection of its own. Never apply the parent's footer to it.
async function prepareChild(id: string, directory: string, runtimeKey: string) {
  const listed = sessions().items.find(row => row.id === id);
  const held = listed ? undefined : sessionRecord(id);
  const record = listed ?? (held && { agent: held.agent, model: held.model && `${held.model.providerID}/${held.model.id}`, variant: held.model?.variant });
  const picks = useSelectionStore.getState();
  const agent = picks.getSessionAgentPick(id) ?? undefined;
  const selected = picks.getSessionModelPick(id);
  const slash = record?.model?.indexOf("/") ?? -1;
  const model = selected ?? (record?.model && slash > 0 ? { providerId: record.model.slice(0, slash), modelId: record.model.slice(slash + 1) } : null);
  const chosenAgent = agent ?? record?.agent;
  const effort = model && chosenAgent ? picks.getAgentModelVariantForSession(id, chosenAgent, model.providerId, model.modelId) : undefined;
  const picked = effort !== undefined && !(record?.model && picks.isSessionModelSwitched(id, `${record.model}#${record.variant ?? ""}`));
  const fallback = model && record?.model === `${model.providerId}/${model.modelId}` ? record?.variant ?? undefined : undefined;
  const choice = model && (selected || picked) ? { providerID: model.providerId, id: model.modelId, variant: picked ? effort ?? undefined : fallback } : undefined;
  const settle = choice ? picks.captureSessionModelPickSettlement(id, choice.providerID, choice.id, runtimeKey) : undefined;
  if (choice || agent) await opencodeClient.applySendSelection(id, { model: choice, agent }, directory, runtimeKey);
  return settle;
}

export function liveForms(session: () => string | null, location: () => string, prepare: () => ((id: string, directory: string) => Promise<() => void>) | null, panel: Pick<FormDockProps, "mode" | "onClearanceChange"> & { pinned?: boolean }): { dock: Dock; childPermissions: () => readonly PermissionRequest[]; refreshPermissions: () => void; sendDismissable: () => ReadonlySet<string>; ownForms: () => readonly FormRequest[] } {
  const scope = computed(() => ({ id: session(), directory: location(), key: getRuntimeKey(), current: captureRuntimeInstance() }));
  const place = memo(() => {
    const { id, directory, key, current } = scope();
    return id && directory ? { directory, key, base: getRuntimeApiBaseUrl(), current } : null;
  }, (previous, next) => previous === next || (previous !== null && next !== null && previous.directory === next.directory && previous.key === next.key && previous.base === next.base && untracked(previous.current)));
  const snapshot = signal<{ owner: ReturnType<typeof place>; forms: readonly FormRequest[] } | null>(null);
  const recordChanges = signal(0);
  cleanup(subscribeSessionRecords(() => recordChanges.update(count => count + 1)));
  const descendants = memo(() => {
    recordChanges();
    const { id } = scope();
    return id ? descendantSessionsOf(id) : [];
  }, (previous, next) => previous.length === next.length && previous.every((session, index) => session === next[index]));
  const tree = computed(() => {
    const listed = sessions().items.map(row => sessionOfNativeRow(row, location()));
    const known = new Set(listed.map(row => row.id));
    return [...listed, ...descendants().filter(session => !known.has(session.id))].filter(row => !isBtwSession(row));
  });
  const ids = memo(() => scope().id ? computeSubtreeIds(tree(), scope().id ?? "") : new Set<string>(),
    (previous, next) => previous.size === next.size && [...previous].every(id => next.has(id)));
  function grouped<T extends { sessionID: string }>(items: readonly T[]) {
    const result: Record<string, T[]> = Object.create(null);
    for (const item of items) (result[item.sessionID] ??= []).push(item);
    return result;
  }
  const groupedForms = computed(() => grouped(snapshot() !== null && snapshot()?.owner === place() ? snapshot()?.forms ?? [] : []));
  const forms = memo(() => [...collectScopedBlockingRequests(ids(), groupedForms(), []), ...(groupedForms()[globalId] ?? [])], areRequestArraysReferentiallyEqual);
  const children = signal<{ owner: ReturnType<typeof scope>; items: PermissionRequest[] } | null>(null);
  const childPermissions = computed(() => children()?.owner === scope() ? collectScopedBlockingRequests(ids(), grouped(children()?.items ?? []), []) : []);
  let refreshPermissions = () => {};
  const parts = signal<Record<string, Part[]>>({});
  const recovery = select(useRecoverableQuestionsStore, state => state);
  const recovered = computed(() => {
    const { id, directory } = scope();
    return id ? deriveRecoveredQuestions({ form: groupedForms(), part: parts() }, recovery(), ids()).filter(q => q.directory === directory) : [];
  });
  let refresh = () => {};
  effect(() => {
    const { key } = scope();
    if (runtime !== key) { runtime = key; resetRecoverableQuestions(); }
    parts.set({});
  });
  const noteQuestions = () => {
    const owner = scope();
    const held = snapshot();
    if (!held || held.owner !== place() || !owner.id) return;
    const { directory } = owner;
    const current = () => owner.current() && untracked(scope) === owner;
    const shown = held.forms.filter(form => ids().has(form.sessionID) || form.sessionID === globalId);
    noteQuestionFormSnapshot(directory, shown);
    const seen = useRecoverableQuestionsStore.getState();
    for (const [k, item] of seen.seen) {
      if (!ids().has(item.sessionID) || item.directory !== directory || seen.outcomes.has(k) || shown.some(form => form.id === item.form.id)) continue;
      void opencodeClient.getSessionMessage(item.sessionID, item.tool.messageID, directory).then(message => {
        if (current()) parts.update(previous => ({ ...previous, [item.tool.messageID]: message.parts }));
      }).catch(error => console.warn("[FormDock] Failed to read question", error));
    }
  };
  effect(() => {
    const owner = place();
    if (!owner) return;
    const { directory } = owner;
    let active = true;
    let sequence = 0;
    let reading = false;
    const current = () => active && owner.current() && untracked(place) === owner;
    const read = () => {
      const ticket = ++sequence;
      reading = true;
      void readLiveForms(() => opencodeClient.listPendingForms({ directories: [directory] }), all => {
        if (!current() || ticket !== sequence) return;
        const previous = untracked(snapshot);
        const next = all.map(form => {
          const old = previous?.owner === owner && previous.forms.find(f => f.id === form.id && f.sessionID === form.sessionID);
          return old && JSON.stringify(old) === JSON.stringify(form) ? old : form;
        }).sort(byId);
        snapshot.set({ owner, forms: next });
        untracked(noteQuestions);
      }).catch(error => console.warn("[FormDock] Failed to read requests", error)).finally(() => {
        if (ticket === sequence) reading = false;
      });
    };
    refresh = read;
    const stream = untracked(() => createEventPipeline({
      sdk: opencodeClient.getScopedSdkClient(directory), transport: "sse", onReconnect: () => { read(); refreshPermissions(); },
      onEvents: (source, events) => {
        if (!current()) return;
        const { id } = untracked(scope);
        const tree = untracked(ids);
        // Tool events can carry the server home rather than the session directory.
        // Route known sessions by tree membership; location-wide forms still need the directory.
        const local = source === GLOBAL_EVENT_DIRECTORY || source === directory;
        const noted = new Set([...useRecoverableQuestionsStore.getState().seen.values()].flatMap(item => item.directory === directory ? [item.sessionID] : []));
        const own = events.filter(event => {
          const target = syncEventSessionID(event);
          return target && (target === globalId ? local : tree.has(target) || noted.has(target));
        });
        if (own.some(event => (event.type === "permission.asked" || event.type === "permission.replied") && event.properties.sessionID !== id)) refreshPermissions();
        applyRecoverableQuestionEvents(directory, own);
        let changed = false;
        for (const event of events) {
          if (event.type !== "form.created" && event.type !== "form.settled") continue;
          const sessionId = syncEventSessionID(event);
          if (!sessionId || (sessionId === globalId && !local)) continue;
          changed = true;
          const created = event.type === "form.created" ? event.properties.form : undefined;
          const formId = event.type === "form.settled" ? event.properties.formID : event.properties.form.id;
          const previous = untracked(snapshot);
          const next = (previous?.owner === owner ? previous.forms : []).filter(f => f.id !== formId || f.sessionID !== sessionId);
          if (created) next.push(created);
          snapshot.set({ owner, forms: next.sort(byId) });
        }
        // A normal event already carries the complete delta. Only invalidate a list racing that delta.
        if (reading && changed) read();
      },
    }));
    untracked(read);
    cleanup(() => { active = false; refresh = () => {}; stream.cleanup(); });
  });
  effect(() => {
    const owner = scope();
    const { id, directory } = owner;
    if (!id || !directory) return;
    let active = true;
    let sequence = 0;
    refreshPermissions = () => {
      const ticket = ++sequence;
      if (untracked(ids).size < 2) return;
      void opencodeClient.listPendingPermissions({ directories: [directory] }).then(all => {
        if (active && owner.current() && untracked(scope) === owner && ticket === sequence) children.set({ owner, items: all.filter(item => item.sessionID !== id && untracked(ids).has(item.sessionID)) });
      }).catch(error => console.warn("[PermissionDock] Failed to read child permissions", error));
    };
    cleanup(() => { active = false; refreshPermissions = () => {}; });
  });
  effect(() => {
    scope();
    ids();
    untracked(() => { noteQuestions(); refreshPermissions(); });
  });
  const settle = async (id: string, formId: string, answer?: Parameters<NonNullable<FormDockProps["replyToForm"]>>[2]) => {
    const owner = scope();
    const listed = place();
    const valid = () => owner === scope() && owner.current() && forms().some(form => form.sessionID === id && form.id === formId);
    if (!valid()) throw new Error("This form is no longer active");
    const remove = () => snapshot.update(value => value && value.owner === listed ? { owner: listed, forms: value.forms.filter(form => form.id !== formId) } : value);
    try {
      const sent = !answer || id === globalId ? undefined : id === owner.id
        ? await (prepare()?.(id, owner.directory) ?? prepareChild(id, owner.directory, owner.key))
        : await prepareChild(id, owner.directory, owner.key);
      if (!valid()) throw new Error("This form is no longer active");
      if (answer) await opencodeClient.replyToForm(id, formId, answer, owner.directory);
      else await opencodeClient.cancelForm(id, formId, owner.directory);
      if (!owner.current()) return;
      sent?.();
      if (answer) noteLocalFormReplied(id, formId);
      else noteLocalFormCancelled(id, formId);
      remove();
    } catch (error) {
      if (owner.current() && isFormRequestNotFoundError(error)) { remove(); if (valid()) refresh(); }
      throw error;
    }
  };
  const dock: Dock = {
    isFromSubagent: id => id !== globalId && id !== session(),
    drafts, testID: "composer-live-form",
    get mode() { return panel.mode; },
    onClearanceChange: panel.onClearanceChange,
    subscribeReveal: watchRequestReveal,
    revealWaitingPage,
    consentOf: readWebSearchConsent,
    openLink: (url) => void openUrl(url).catch(() => undefined),
    get forms() { return forms(); }, get recovered() { return recovered(); },
    get runtimeKey() { return scope().key; }, get offline() { return chatActionUnavailable(); },
    replyToForm: settle, cancelForm: (id, formId) => settle(id, formId),
    failureOf: formFailureOf,
    cancelRecoveredForm: noteLocalFormCancelled,
    sendRecoveredFormAnswer: async (question, text) => {
      const owner = scope();
      const { sessionID: id, directory, form } = question;
      await submitRecoveredAnswer(id, form.id, async () => {
        const message = await opencodeClient.getSessionMessage(id, question.toolMessageID, directory).catch(() => null);
        const assistant = message?.info.role === "assistant" ? message.info : null;
        if (!owner.current()) throw new Error("Runtime changed");
        const record = assistant ? null : await opencodeClient.getSession(id, directory).catch(() => null);
        const saved = useSelectionStore.getState().getSessionModelSelection(id);
        const model = assistant ? { providerID: assistant.providerID, id: assistant.modelID, variant: assistant.variant } : record?.model ?? (saved && { providerID: saved.providerId, id: saved.modelId });
        if (!model) throw new Error("No model is recorded for this question");
        if (!owner.current() || owner !== scope() || !ids().has(id)) throw new Error("Session changed");
        const deferred = question.evidence === "deferred-on-send";
        await opencodeClient.sendMessage({ runtimeKey: owner.key, id, directory, model, providerID: model.providerID,
          agent: assistant?.agent ?? record?.agent ?? useSelectionStore.getState().getSessionAgentSelection(id) ?? undefined,
          text: deferred ? `${DEFERRED_ANSWER_LEAD_IN}\n\n${text}` : text, metadata: deferred ? deferredAnswerMetadata(form.id) : undefined });
        if (owner.current()) noteLocalFormReplied(id, form.id);
      });
    },
  };
  const ownForms = () => groupedForms()[scope().id ?? ""] ?? [];
  if (!panel.pinned) {
    effect(() => {
      const { id } = scope();
      openForms.set(id ? { sessionId: id, forms: ownForms() } : null);
    });
    cleanup(() => openForms.set(null));
  }
  return {
    dock, childPermissions, refreshPermissions: () => refreshPermissions(),
    sendDismissable: () => computeSendDismissableSubtreeIds(tree(), scope().id ?? ""),
    ownForms,
  };
}
