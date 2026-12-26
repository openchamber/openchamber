import { computed, Text, View } from "nsh";

import type { GitActionRecovery } from "@/components/views/git/useGitOperationRecovery";
import { t } from "../lib/i18n";
import { oneLine } from "../lib/one-line";
import { Button } from "./button";
import { cx } from "./class-names";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Tooltip as ButtonTooltip } from "./tooltip";

export type GitOperationStatusProps = {
  entry: GitActionRecovery | undefined;
  onRefresh: () => void;
  onCancel: () => void;
  className?: string;
  testID?: string;
};

const REFERENCE_CLASS = "break-all font-mono text-[12px] leading-[17px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground";

export function GitOperationStatus(props: GitOperationStatusProps) {
  const id = (part: string) => props.testID && `${props.testID}-${part}`;

  const status = computed(() => {
    const entry = props.entry;
    const reads = entry?.reads ?? [];
    const restored = entry?.pending ?? [];
    const runningReads = entry?.executing ? [] : reads.filter(({ operation, availability }) =>
      availability === "available" && operation.state === "running");
    const settledReads = reads.filter(({ operation, availability }) => availability === "unavailable"
      || (operation.state !== "planned" && operation.state !== "running" && operation.state !== "succeeded"));
    const problem = entry?.problem === "reconciling" && !restored.length ? null : entry?.problem;
    const unreadRestored = restored.filter((reference) =>
      !reads.some((read) => read.operation.operationId === reference.operationId));

    const last = reads.at(-1);
    const canCancel = last?.availability === "unavailable"
      && (last.operation.state === "planned" || last.operation.state === "running");
    const unknown = unreadRestored.length > 0 || settledReads.some(({ operation, availability }) =>
      availability === "unavailable" || operation.state === "outcome-unknown");

    return { runningReads, settledReads, unreadRestored, problem, canCancel, unknown };
  });
  const problem = () => {
    const value = status().problem;
    return value ? <Text testID={id("problem")} class="text-status-warning">{t(`gitView.operation.recovery.${value}`)}</Text> : null;
  };
  const showActions = () => Boolean(status().unknown || status().problem || status().runningReads.length);
  const showPanel = () => showActions() || status().settledReads.length > 0;

  return (
    <If when={showPanel()}>
      <View
        testID={props.testID}
        class={cx("min-w-0 shrink-0 rounded-lg bg-oc-tile p-3 text-start text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] antialiased", props.className)}
        role="region"
        accessibilityLiveRegion="polite"
        accessibilityLabel={t("gitView.operation.title")}
        accessibilityState={{ busy: props.entry?.checking }}
      >
        <ScrollableOverlay
          testID={id("scroll")}
          outerClass="max-h-48"
          class="max-h-48"
          contentClass="gap-1"
          fillContainer={false}
          disableHorizontal
        >
          {problem()}
          {status().runningReads.map((_, index) => (
            <Text testID={id(`running-${index}`)} class="text-foreground">
              {t("gitView.operation.state.running")}
            </Text>
          ))}
          {status().unreadRestored.map((reference, index) => (
            <View testID={id(`restored-${index}`)} class="gap-1 text-muted-foreground">
              <Text testID={id(`restored-${index}-status`)}>{t("gitView.operation.state.unavailable")}</Text>
              <Text testID={id(`restored-${index}-reference`)} class={REFERENCE_CLASS}>{reference.operationId}</Text>
            </View>
          ))}
          {status().settledReads.map(({ operation, availability }, index) => {
            const unavailable = availability === "unavailable" || operation.state === "outcome-unknown";
            const row = `settled-${index}`;
            const hydrationProblems = operation.hydration
              ? [
                ...operation.hydration.submodules.map((item) => ({ ...item, kind: "submodule" as const })),
                ...operation.hydration.lfs.map((item) => ({ ...item, kind: "lfs" as const })),
              ].filter((item) => item.status !== "succeeded" && item.status !== "not-needed")
              : [];

            return (
              <View testID={id(row)} class="gap-1">
                <Text testID={id(`${row}-status`)} class="text-foreground">
                  {t(`gitView.operation.state.${availability === "unavailable" ? "unavailable" : operation.state}`)}
                </Text>
                {"error" in operation ? (
                  <Text testID={id(`${row}-error`)} class="break-words text-muted-foreground">{oneLine(operation.error.message)}</Text>
                ) : null}
                {operation.stepResults?.map((step, stepIndex) => (
                  <View testID={id(`${row}-step-${stepIndex}`)} class="flex-row justify-between gap-3 text-muted-foreground">
                    <Text testID={id(`${row}-step-${stepIndex}-label`)} class="min-w-0 shrink">{t(`gitView.sync.${step.step}`)}</Text>
                    <Text testID={id(`${row}-step-${stepIndex}-status`)} class="min-w-0 shrink">
                      {t(`gitView.operation.state.${step.status}`)}
                    </Text>
                  </View>
                ))}
                {hydrationProblems.map((item, itemIndex) => (
                  <Text
                    testID={id(`${row}-hydration-${itemIndex}`)}
                    class="break-words text-muted-foreground"
                  >
                    {`${item.path} · ${t(`gitView.hydration.kind.${item.kind}`)} · ${t(`gitView.hydration.status.${item.status}`)}`}
                    {item.endpoint ? <>{" · "}<Text class="font-mono">{item.endpoint.displayUrl}</Text></> : null}
                  </Text>
                ))}
                {unavailable ? <Text testID={id(`${row}-reference`)} class={REFERENCE_CLASS}>{operation.operationId}</Text> : null}
              </View>
            );
          })}
          <If when={status().unknown}>
            <Text testID={id("unknown")} class="text-status-warning">{t("gitView.operation.unknownHint")}</Text>
            <Text testID={id("inspect")} class="text-muted-foreground">{t("gitView.operation.recovery.inspect")}</Text>
          </If>
        </ScrollableOverlay>
        <If when={showActions()}>
          <View testID={id("actions")} class="mt-3 flex-row flex-wrap gap-2">
            <ButtonTooltip
              sideOffset={8}
              testID={id("refresh-tooltip")}
              triggerTestID={id("refresh-trigger")}
              triggerClass="self-start shrink-0"
              content={<Text>{t("contextTooltips.git.checkOperation")}</Text>}
            >
              <Button
                testID={id("refresh")}
                variant="outline"
                size="sm"
                class="focus-visible:bg-btn-outline-bg-hover"
                disabled={props.entry?.checking}
                onPress={() => props.onRefresh()}
                label={t("gitView.operation.refresh")}
              />
            </ButtonTooltip>
            <If when={status().canCancel}>
              <Button
                testID={id("cancel")}
                variant="ghost"
                size="sm"
                class="focus-visible:bg-btn-ghost-bg-hover"
                disabled={props.entry?.checking}
                onPress={() => props.onCancel()}
                label={t("gitView.operation.cancel")}
              />
            </If>
          </View>
        </If>
      </View>
    </If>
  );
}
