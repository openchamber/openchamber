import { cleanup, computed, effect, signal, Text, untracked, View } from "nsh";

import { formatGoalTokens, SESSION_GOAL_OBJECTIVE_CHAR_LIMIT } from "@/lib/sessionGoalMetadata";
import type { SessionGoalPayload, SessionGoalStatus } from "@/lib/sessionGoalMetadata";
import { sessionGoalStatusLabelKey } from "@/lib/sessionGoalPresentation";
import type { SetSessionGoalInput } from "../app/goals/goal-actions";
import { direction, t } from "../lib/i18n";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { NumberInput } from "./number-input/number-input";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Textarea } from "./textarea";
import { toast } from "./toast";

export type SessionGoalDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: string;
  directory?: string;
  isMobile?: boolean;
  goal?: SessionGoalPayload | null;
  objectiveContent?: string | null;
  goalCheckAvailable?: boolean;
  setSessionGoal?: (sessionId: string, directory: string | undefined, input: SetSessionGoalInput, existing: SessionGoalPayload | null) => Promise<void>;
  clearSessionGoal?: (sessionId: string, directory: string | undefined) => Promise<void>;
  testID?: string;
};

const LABEL = "text-[13.5px] leading-[20px] text-foreground";
const META = "text-[12.5px] leading-[18px] text-muted-foreground";
const STATUS_DOT = {
  active: "bg-status-info",
  paused: "bg-muted-foreground",
  blocked: "bg-status-warning",
  budgetLimited: "bg-status-warning",
  complete: "bg-status-success",
} satisfies Record<SessionGoalStatus, string>;

function partID(id: string | undefined, part: string) {
  return id === undefined ? undefined : `${id}-${part}`;
}

function limitObjectiveEdit(previous: string, next: string) {
  const limit = SESSION_GOAL_OBJECTIVE_CHAR_LIMIT;
  if (next.length <= limit || next.length < previous.length) return next;

  let start = 0;
  while (start < previous.length && previous[start] === next[start]) start += 1;
  let previousEnd = previous.length;
  let nextEnd = next.length;
  while (previousEnd > start && nextEnd > start && previous[previousEnd - 1] === next[nextEnd - 1]) {
    previousEnd -= 1;
    nextEnd -= 1;
  }
  const available = limit - start - (previous.length - previousEnd);
  if (available < 0) return previous;
  const insertion = next.slice(start, start + available).replace(/[\uD800-\uDBFF]$/u, "");
  return previous.slice(0, start) + insertion + previous.slice(previousEnd);
}

export function SessionGoalDialog(props: SessionGoalDialogProps) {
  return () => props.open ? <OpenSessionGoalDialog {...props} /> : null;
}

function OpenSessionGoalDialog(props: SessionGoalDialogProps) {
  const title = () => props.goal ? t("chat.goal.dialog.titleManage") : t("chat.goal.dialog.titleCreate");
  return () => props.isMobile ? (
    <MobileOverlayPanel
      open
      title={title()}
      testID={props.testID}
      closeLabel={t("dialog.common.actions.close")}
      onClose={() => props.onOpenChange(false)}
    >
      <SessionGoalDialogBody {...props} />
    </MobileOverlayPanel>
  ) : (
    <Dialog open onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogContent
        class="max-w-lg"
        testID={props.testID}
        backdropTestID={partID(props.testID, "backdrop")}
        layerStyle={{ direction: direction() }}
      >
        <DialogHeader>
          <DialogTitle testID={partID(props.testID, "title")}>{title()}</DialogTitle>
        </DialogHeader>
        <SessionGoalDialogBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

function SessionGoalDialogBody(props: SessionGoalDialogProps) {
  const busy = signal(false);
  const goalId = computed(() => props.goal?.id);
  const formKeys = computed(() => [JSON.stringify([props.sessionId, props.directory, goalId()])]);
  let mounted = true;
  cleanup(() => { mounted = false; });

  const run = async (action: (() => Promise<void>) | undefined) => {
    if (busy()) return;
    if (!action) {
      toast.error(t("chat.goal.toast.actionFailed"));
      return;
    }

    const sessionId = props.sessionId;
    const directory = props.directory;
    const savedGoalId = props.goal?.id;
    busy.set(true);
    try {
      await action();
      const currentGoalId = props.goal?.id;
      const replaced = savedGoalId && currentGoalId && savedGoalId !== currentGoalId;
      if (mounted && !replaced && props.open && props.sessionId === sessionId && props.directory === directory) {
        props.onOpenChange(false);
      }
    } catch (error) {
      if (mounted) {
        console.warn("[session-goal] action failed:", error);
        toast.error(t("chat.goal.toast.actionFailed"));
      }
    } finally {
      if (mounted) busy.set(false);
    }
  };

  return (
    <Each of={formKeys()} key={(key) => key}>
      {() => <SessionGoalForm {...props} busy={busy()} run={run} />}
    </Each>
  );
}

type SessionGoalFormProps = SessionGoalDialogProps & {
  busy: boolean;
  run: (action: (() => Promise<void>) | undefined) => Promise<void>;
};

function SessionGoalForm(props: SessionGoalFormProps) {
  const savedObjective = () => props.goal?.objectiveFile ? props.objectiveContent ?? "" : props.goal?.objective ?? "";
  const objective = signal(untracked(savedObjective));
  const budgetEnabled = signal(untracked(() => Boolean(props.goal?.tokenBudget)));
  const tokenBudget = signal(untracked(() => props.goal?.tokenBudget ?? 200_000));
  const hasGoal = computed(() => props.goal != null);
  const completed = computed(() => props.goal?.status === "complete");
  const cannotCheck = () => props.goalCheckAvailable === false && !hasGoal();
  const budgetValue = () => budgetEnabled() ? tokenBudget() : null;
  const trimmedObjective = () => objective().trim();
  const canSave = () =>
    !completed() && !cannotCheck() && trimmedObjective().length > 0 &&
    (!hasGoal() || trimmedObjective() !== savedObjective() || budgetValue() !== (props.goal?.tokenBudget ?? null));
  const id = (part: string) => partID(props.testID, part);

  const hasObjectiveFile = computed(() => props.goal?.objectiveFile === true);
  effect(() => {
    if (!hasObjectiveFile()) return;
    const content = props.objectiveContent;
    if (content != null && untracked(objective) === "") objective.set(content);
  });

  const save = () => {
    if (!canSave()) return;
    const action = props.setSessionGoal;
    void props.run(action && (() => action(
      props.sessionId,
      props.directory,
      { objective: trimmedObjective(), tokenBudget: budgetValue() },
      props.goal ?? null,
    )));
  };
  const clear = () => {
    const action = props.clearSessionGoal;
    void props.run(action && (() => action(props.sessionId, props.directory)));
  };

  return (
    <View class="gap-3">
      {hasGoal() ? <GoalStatus goal={props.goal} testID={id("status")} /> : null}
      {completed() ? (
        <ScrollableOverlay frameTestID={id("completed")} outerClass="max-h-48" fillContainer={false} disableHorizontal>
          <Text class={`whitespace-pre-wrap break-words ${META}`}>{props.objectiveContent ?? props.goal?.objective}</Text>
        </ScrollableOverlay>
      ) : (
        <>
          <View class="gap-1">
            <View class="flex-row items-baseline justify-between gap-2">
              <Text class={LABEL}>{t("chat.goal.dialog.objectiveLabel")}</Text>
              <Text
                testID={id("counter")}
                class="text-[12px] leading-[17px] tabular-nums text-muted-foreground"
                accessibilityLabel={t("chat.goal.counter.aria")}
              >
                {`${objective().length}/${SESSION_GOAL_OBJECTIVE_CHAR_LIMIT}`}
              </Text>
            </View>
            <Textarea
              testID={id("objective")}
              value={objective()}
              onChange={(value) => objective.set(limitObjectiveEdit(objective(), value))}
              placeholder={t("chat.goal.dialog.objectivePlaceholder")}
              accessibilityLabel={t("chat.goal.dialog.objectivePlaceholder")}
              resizeLabel={t("textarea.resizeHandleAria")}
              class="text-[14px] leading-[21px]"
              outerClass="h-[7.75rem] focus-within:hover:!bg-field-bg"
            />
          </View>
          <View class="flex-row items-center gap-8">
            <View
              testID={id("budget")}
              class="flex-row items-center gap-2"
              role="button"
              accessibilityLabel={t("chat.goal.dialog.budgetLabel")}
              accessibilityState={{ pressed: budgetEnabled() }}
              onPress={() => budgetEnabled.set(!budgetEnabled())}
            >
              <Checkbox
                testID={id("checkbox")}
                checked={budgetEnabled()}
                onChange={(checked) => budgetEnabled.set(checked)}
                ariaLabel={t("chat.goal.dialog.budgetLabel")}
              />
              <Text class={LABEL}>{t("chat.goal.dialog.budgetLabel")}</Text>
            </View>
            {budgetEnabled() ? (
              <NumberInput
                testID={id("amount")}
                value={tokenBudget()}
                onValueChange={(value) => tokenBudget.set(value > 0 ? Math.floor(value) : 1000)}
                min={1000}
                max={100_000_000}
                step={50_000}
                label={t("chat.goal.dialog.budgetLabel")}
                decreaseLabel={t("numberInput.actions.decreaseAria")}
                increaseLabel={t("numberInput.actions.increaseAria")}
                mobile={props.isMobile}
              />
            ) : null}
          </View>
        </>
      )}
      {cannotCheck() ? <Text testID={id("unavailable")} class={META}>{t("chat.goal.dialog.noSmallModel")}</Text> : null}
      <View class="flex-row items-center gap-2 pt-1">
        {hasGoal() ? (
          <Button
            testID={id("clear")}
            variant="destructive"
            size="sm"
            disabled={props.busy}
            onPress={clear}
            label={t("chat.goal.action.clear")}
          />
        ) : null}
        <View class="flex-1 flex-row items-center justify-end gap-2">
          <Button
            testID={id("cancel")}
            variant="ghost"
            size="sm"
            disabled={props.busy}
            onPress={() => props.onOpenChange(false)}
            label={t("chat.goal.action.cancel")}
          />
          {completed() ? null : (
            <Button
              testID={id("save")}
              size="sm"
              disabled={props.busy || !canSave()}
              onPress={save}
              label={hasGoal() ? t("chat.goal.action.save") : t("chat.goal.action.start")}
            />
          )}
        </View>
      </View>
    </View>
  );
}

function GoalStatus(props: { goal: SessionGoalPayload | null | undefined; testID?: string }) {
  const status = () => props.goal?.status ?? "active";
  const usage = () => {
    const goal = props.goal;
    if (!goal) return "";
    const used = formatGoalTokens(goal.tokensUsed);
    const tokens = goal.tokenBudget
      ? t("chat.goal.usage.tokensWithBudget", { used, budget: formatGoalTokens(goal.tokenBudget) })
      : t("chat.goal.usage.tokens", { used });
    return `${tokens} · ${t("chat.goal.usage.turns", { turns: goal.turnsUsed })}`;
  };
  const reason = () => status() === "blocked" || status() === "budgetLimited" ? props.goal?.statusReason : undefined;
  const model = () => [props.goal?.evaluationProviderID, props.goal?.evaluationModelID].filter(Boolean).join("/");
  return (
    <View testID={props.testID} class="gap-1 rounded-lg bg-surface-elevated p-2">
      <View class="flex-row items-center gap-2">
        <View accessibilityElementsHidden class={`size-2 shrink-0 rounded-full ${STATUS_DOT[status()]}`} />
        <Text class={LABEL}>{t(sessionGoalStatusLabelKey[status()])}</Text>
        <Text testID={partID(props.testID, "usage")} class={`shrink tabular-nums ${META}`}>{usage()}</Text>
      </View>
      {reason() ? <Text class={META}>{reason()}</Text> : null}
      {model() ? (
        <View class="flex-row items-baseline gap-2 text-[12.5px] leading-[18px]">
          <Text class="text-muted-foreground">{t("chat.goal.dialog.evaluationModelLabel")}</Text>
          <Text class="min-w-0 shrink break-all text-foreground">{model()}</Text>
        </View>
      ) : null}
    </View>
  );
}
