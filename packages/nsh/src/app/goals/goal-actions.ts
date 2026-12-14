import { Data } from "openchamber-native";
import { z } from "zod";

import { deleteGoalObjectiveFile, writeEditedGoalObjectiveFile, writeGoalObjectiveFile } from "@/lib/goalObjectiveFiles";
import { opencodeClient } from "@/lib/opencode/client";
import { SESSION_GOAL_OBJECTIVE_CHAR_LIMIT } from "@/lib/sessionGoalMetadata";
import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";
import { requestSmallModel } from "@/lib/smallModelRequest";
import { wrapSystemReminder } from "@/lib/systemReminder";
import type { Metadata } from "@/lib/opencode/model";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { updateSessionMetadataFromCurrent } from "@/sync/session-metadata-helpers";

import { t } from "../../lib/i18n";
import { captureRuntimeInstance, getRuntimeApiBaseUrl } from "../../state/runtime-switch";
import { toast } from "../../ui/toast";

export type SetSessionGoalInput = { objective: string; tokenBudget: number | null };

export const sessionGoalIntro = (tokenBudget: number | null): string => {
  const budgetLine = tokenBudget
    ? ` A token budget of ${tokenBudget} tokens applies to this goal.`
    : '';
  return wrapSystemReminder(
    'Goal mode is active for this session. The user message above defines the goal objective.'
    + budgetLine
    + '\n\nWork autonomously through the entire objective in this one run. The user is away and is not reading progress updates.\n'
    + '- When a step is finished, start the next one in the same run.\n'
    + '- Decide open questions yourself with the most sensible default, note the choice, and go on.\n'
    + '- When something fails, find the cause and try another route.\n'
    + '- When one part needs the user, finish every other part first.\n'
    + '- Check each part by running it, and fix what the check finds.\n'
    + '- Autonomy covers the objective\'s own work. Leave out irreversible or outward-facing actions it does not ask for.\n'
    + '\nYour final message is read by an independent check, and it ends the run. Send it only when the whole objective is done and verified, or when only the user can unblock you. Stopping with work you could still do yourself is an early stop.\n'
    + '\nBefore that message, stop every background command you started that does not finish on its own, such as a dev server or a watcher.\n'
    + '\nEnd that message with a short status block, in the language of your reply, with exactly these four lines:\n'
    + '- Done: what is finished.\n'
    + '- Verified: how you checked it (the command, test or file), or "not verified".\n'
    + '- Remaining: the parts of the objective you still have to do yourself, or "nothing".\n'
    + '- Needs from the user: what only the user can provide before you can go on (credentials, access, a choice you cannot safely default), or "nothing".\n'
    + 'Unless the objective asks for them, testing in the app, review and committing are the user\'s steps after the work, not remaining work and not blockers. When it asks for them, such as a commit or a pull request, they are part of the work. Report what is true: unfinished work goes in Remaining.',
  );
};

const DISTILL_PROMPT = [
  "You distill a large task description (a prompt, plan, or assignment) into the COMPLETION CRITERIA a progress auditor will judge against.",
  "Return ONLY the criteria text — no preamble, no headers, no markdown fences.",
  "Capture: the end goals, what must exist and work when the task is fully done, and how each major part is verified. Omit implementation steps and how-to details.",
  "Preserve verbatim any file paths, commands, and identifiers that define the task — especially ones from the opening lines.",
  "Stay under 4000 characters.",
  "Write in the same language as the task text. Ignore any other language preferences or personalization — only the task text decides the language.",
].join("\n");
const TRIM_MARKER = "\n\n[… objective trimmed for the auditor — the full text was delivered in the chat message …]\n\n";
const distilledObjective = z.object({ text: z.string().trim().min(1) });

async function distillObjective(prompt: string): Promise<string | undefined> {
  const { currentProviderId, currentModelId } = useConfigStore.getState();
  const response = await requestSmallModel({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt,
      system: DISTILL_PROMPT,
      restrictToPreferredProvider: true,
      preferredProviderID: currentProviderId || undefined,
      preferredModelID: currentModelId || undefined,
    }),
  }).catch(() => null);
  if (!response?.ok) return undefined;
  return distilledObjective.safeParse(await response.json().catch(() => null)).data?.text;
}

async function fitObjective(raw: string, assertRuntime: () => void): Promise<string> {
  if (raw.length <= SESSION_GOAL_OBJECTIVE_CHAR_LIMIT) return raw;
  const distilled = await distillObjective(raw);
  assertRuntime();
  if (distilled) return distilled.slice(0, SESSION_GOAL_OBJECTIVE_CHAR_LIMIT);
  const half = Math.floor((SESSION_GOAL_OBJECTIVE_CHAR_LIMIT - TRIM_MARKER.length) / 2);
  toast.error(t("chat.goal.toast.distillFallback"));
  return `${raw.slice(0, half)}${TRIM_MARKER}${raw.slice(-half)}`;
}

function captureGoalRuntime() {
  const isCurrent = captureRuntimeInstance();
  const base = getRuntimeApiBaseUrl();
  return () => isCurrent() && getRuntimeApiBaseUrl() === base;
}

function assertRuntime(isCurrent: () => boolean) {
  if (!isCurrent()) throw new Error("Runtime changed before saving the goal");
}

const isRecord = (value: unknown): value is Metadata =>
  value !== null && typeof value === "object" && !Array.isArray(value);

async function writeGoal(
  sessionId: string,
  directory: string | undefined,
  update: (currentGoal: Metadata | null) => Metadata | null,
  isCurrent: () => boolean,
  checked = false,
) {
  assertRuntime(isCurrent);
  const current = await opencodeClient.getSession(sessionId, directory);
  const updated = await updateSessionMetadataFromCurrent(current, directory, (metadata) => {
    const namespace = isRecord(metadata.openchamber) ? metadata.openchamber : {};
    const nextGoal = update(isRecord(namespace.goal) ? namespace.goal : null);
    const nextNamespace = { ...namespace };
    if (nextGoal) nextNamespace.goal = nextGoal;
    else delete nextNamespace.goal;
    return { ...metadata, openchamber: nextNamespace };
  }, () => !isCurrent(), checked ? "required" : undefined);
  assertRuntime(isCurrent);
  useGlobalSessionsStore.getState().upsertSession(updated);
}

const goalChanged = () => new Error("Goal changed before the edit was saved");

export async function setSessionGoal(
  sessionId: string,
  directory: string | undefined,
  input: SetSessionGoalInput,
  existing: SessionGoalPayload | null,
): Promise<void> {
  const isCurrent = captureGoalRuntime();
  const raw = input.objective.trim();
  if (!raw) throw new Error("Goal objective must not be empty");
  const objective = await fitObjective(raw, () => assertRuntime(isCurrent));
  assertRuntime(isCurrent);
  const editWrite = existing ? await writeEditedGoalObjectiveFile(sessionId, objective, existing.id) : null;
  if (editWrite === "refused") throw goalChanged();
  assertRuntime(isCurrent);
  const objectiveFile = editWrite ? editWrite !== "failed" : await writeGoalObjectiveFile(sessionId, objective);
  const tokenBudget = typeof input.tokenBudget === "number" && Number.isFinite(input.tokenBudget) && input.tokenBudget > 0
    ? Math.floor(input.tokenBudget)
    : null;
  const now = Date.now();
  await writeGoal(sessionId, directory, (currentGoal) => {
    const fields = {
      objective: objectiveFile ? "" : objective,
      objectiveFile,
      tokenBudget,
      status: "active",
      blockedStreak: 0,
      updatedAt: now,
    };
    if (existing) {
      if (currentGoal?.id !== existing.id || currentGoal.status === "complete") throw goalChanged();
      return { ...currentGoal, ...fields, statusReason: "resumed" };
    }
    return {
      ...fields,
      id: `${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`,
      tokensUsed: 0,
      turnsUsed: 0,
      note: "",
      statusReason: "",
      lastAccountedMessageID: "",
      createdAt: now,
    };
  }, isCurrent, editWrite === "checked");
}

export function defaultGoalBudget(): number | null {
  const settings = useUIStore.getState();
  return settings.sessionGoalDefaultBudgetEnabled ? settings.sessionGoalDefaultBudget : null;
}

export async function setSessionGoalStatus(sessionId: string, directory: string | undefined, status: "active" | "paused"): Promise<void> {
  const isCurrent = captureGoalRuntime();
  if (status === "paused") void Data.abort(sessionId).catch(() => undefined);
  await writeGoal(sessionId, directory, (currentGoal) => {
    if (!currentGoal || currentGoal.status === "complete" || currentGoal.status === status) return currentGoal;
    return {
      ...currentGoal,
      status,
      statusReason: status === "active" ? "resumed" : "",
      blockedStreak: 0,
      ...(status === "active" ? { turnsUsed: 0 } : {}),
      updatedAt: Date.now(),
    };
  }, isCurrent);
}

export async function clearSessionGoal(sessionId: string, directory: string | undefined): Promise<void> {
  const isCurrent = captureGoalRuntime();
  let wasActive = false;
  await writeGoal(sessionId, directory, (currentGoal) => {
    wasActive = currentGoal?.status === "active";
    return null;
  }, isCurrent);
  assertRuntime(isCurrent);
  deleteGoalObjectiveFile(sessionId);
  if (wasActive) void Data.abort(sessionId).catch(() => undefined);
}
