import { computed, effect, signal, Text, untracked, View, windowSize } from "nsh";

import { referenceNumberLabel } from "@/components/references/referencePickerItems";
import type { RepositoryChangeRequestReference, SourceControlReadContext } from "@/lib/api/types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { SourceControlProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { CI, CIRun } from "@/lib/source-control/types";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import { CheckRunList } from "./check-run-list";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "./dialog/dialog";
import { Icon } from "./icon";
import { ChecksSummaryLine } from "./reference-preview";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { Tooltip } from "./tooltip";
import { t } from "../lib/i18n";
import { formatDateTimeForPreference } from "../lib/timeFormat";
import { select } from "../state/bind";

export type ChecksDialogEntry = { result: { ci: CI | null } | null; hasCIDetails: boolean; isLoading: boolean; error: string | null };
type CIRequest = { includeCIDetails: true; force: true; project: { owner: string; name: string } };
export type SourceBoardChecksDialogProps = {
  pull: RepositoryChangeRequestReference;
  context: SourceControlReadContext;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onAttachFailed?: (runs: CIRun[]) => void;
  descriptor?: SourceControlProviderDescriptor;
  entry?: ChecksDialogEntry;
  ensure?: (context: SourceControlReadContext, number: number, request: CIRequest) => void | Promise<void>;
  scheduleRefresh?: (refresh: () => void, periodMs: number) => () => void;
  testID?: string;
};
const RUNNING_REFRESH_MS = 35_000;
const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
const NO_RUNS: CIRun[] = [];
const failed = (run: CIRun) => {
  const conclusion = run.conclusion?.toLowerCase();
  return Boolean(conclusion && !["success", "neutral", "skipped"].includes(conclusion));
};
function schedule(refresh: () => void, ms: number) {
  const interval = setInterval(refresh, ms);
  return () => clearInterval(interval);
}
function toggle(values: ReadonlySet<string>, key: string): Set<string> {
  const copy = new Set(values);
  if (!copy.delete(key)) copy.add(key);
  return copy;
}

export function SourceBoardChecksDialog(props: SourceBoardChecksDialogProps) {
  const timePreference = select(useUIStore, (state) => state.timeFormatPreference);
  const expandedRuns = signal<Set<string>>(new Set());
  const expandedSteps = signal<Set<string>>(new Set());
  const expansion = {
    get runs() { return expandedRuns(); },
    get steps() { return expandedSteps(); },
    toggleRun: (key: string) => expandedRuns.set(toggle(untracked(expandedRuns), key)),
    toggleStep: (key: string) => expandedSteps.set(toggle(untracked(expandedSteps), key)),
  };
  const ci = () => props.entry?.hasCIDetails ? props.entry.result?.ci ?? null : null;
  const runs = () => ci()?.runs ?? NO_RUNS;
  const incomplete = () => {
    const current = ci();
    return !!props.entry?.hasCIDetails && (!current || (current.summary.state === "unknown" && current.summary.total > 0));
  };
  const running = computed(() => incomplete() || runs().some((run) => run.status === "in_progress" || run.status === "queued"));
  const now = signal(Date.now());
  const part = (id: string) => props.testID ? `${props.testID}-${id}` : undefined;

  effect(() => {
    if (!props.open) return;
    const { context, pull, ensure } = props;
    const refresh = () => {
      now.set(Date.now());
      void ensure?.(context, pull.number, { includeCIDetails: true, force: true, project: { owner: pull.sourceRepo.owner, name: pull.sourceRepo.repo } });
    };
    const refreshWhileRunning = running();
    untracked(refresh);
    if (refreshWhileRunning) return (props.scheduleRefresh ?? schedule)(refresh, RUNNING_REFRESH_MS);
  });

  const timestamp = (value?: string) => {
    if (!value) return "";
    const stamp = Date.parse(value);
    return Number.isFinite(stamp) ? formatDateTimeForPreference(stamp, timePreference(), { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : value;
  };
  return () => {
    const details = ci();
    const items = runs();
    const partial = incomplete();
    const title = t("sourceBoard.checks.title", { reference: referenceNumberLabel(props.pull, props.descriptor ?? unknownProviderDescriptor(props.pull.provider)) });
    const error = props.entry?.error;
    return (
      <Dialog open={props.open} onOpenChange={props.onOpenChange}>
        <DialogContent ownScroll testID={props.testID} accessibilityLabel={title} class={`w-[${Math.min(640, windowSize().width - 32)}px] max-h-[${Math.min(768, windowSize().height * 0.8)}px] max-w-[672px]`}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {details ? <View class={`flex-row items-center gap-1.5 ${META} text-muted-foreground`}>
              <ChecksSummaryLine checks={details.summary} />
              {props.onAttachFailed && items.some(failed) ? <Tooltip sideOffset={6} triggerClass="ms-auto" content={t("contextTooltips.tracker.attachFailedChecks")}>
                <Button testID={part("attach")} variant="outline" size="xs" onPress={() => props.onAttachFailed?.(items)}><Icon name="attachment-2" class="size-3.5" /><Text>{t("gitView.pr.actions.resolveFailedChecks")}</Text></Button>
              </Tooltip> : null}
            </View> : null}
          </DialogHeader>
          {partial && !error ? <Text testID={part("incomplete")} accessibilityLiveRegion="polite" class={`${META} text-muted-foreground`}>{t("sourceBoard.checks.incomplete")}</Text> : null}
          {items.length > 0 ? <ScrollableOverlay testID={part("runs")} outerClass="shrink" reserveScrollbar={false} disableHorizontal><CheckRunList runs={items} now={now()} expansion={expansion} formatTimestamp={timestamp} /></ScrollableOverlay>
            : error ? <Text role="alert" class={`${META} text-status-error-text`}>{t("sourceBoard.checks.loadFailed", { error })}</Text>
              : partial ? null : !details || props.entry?.isLoading ? <View class="items-center py-8" accessibilityLiveRegion="polite"><Spinner testID={part("loading")} class="size-5 text-muted-foreground" /></View>
                : <Text class={`py-6 text-center ${META} text-muted-foreground`}>{t("sourceBoard.checks.empty")}</Text>}
        </DialogContent>
      </Dialog>
    );
  };
}
