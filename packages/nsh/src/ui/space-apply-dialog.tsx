import { cleanup, computed, Image, signal, Text, untracked, View } from "nsh";
import type { SpaceApplyRefusal } from "@/lib/spaces/space-apply";
import type { SpaceApplyOutcome, SpaceApplyPreview, SpaceApplyRequest, SpaceReportedPaths } from "@/lib/spaces/spaces-api";
import { useUIStore } from "@/stores/useUIStore";

import { currentIntlLocale, direction, t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "./dialog/dialog";
import { icons } from "./icons";
import { Input, InputEscapeAction } from "./input/input";
import { MobileOverlayPanel } from "./mobile-overlay-panel/mobile-overlay-panel";
import { Radio } from "./radio";
import { ScrollableOverlay } from "./scrollable-overlay";
import { Spinner } from "./spinner";
import { toast } from "./toast";
import { scaled, textLine } from "./root-size";

export type ApplyRefusal =
  | Exclude<SpaceApplyRefusal, { kind: "other" }>
  | { kind: "other"; failureText: string };

export type ClassifiedApplyRefusal = ApplyRefusal & { changesClosed: boolean };

export type ApplyPreviewRead =
  | { kind: "reading" }
  | { kind: "read"; preview: SpaceApplyPreview }
  | { kind: "refused"; refusal: ApplyRefusal };

export type ApplyResult =
  | { kind: "applied"; outcome: Pick<SpaceApplyOutcome, "applied" | "kept"> }
  | { kind: "refused"; refusal: ClassifiedApplyRefusal }
  | { kind: "overtaken" };

type ApplyMode = SpaceApplyRequest["as"];

export type SpaceApplyDialogProps = {
  spaceId?: string | null;
  name?: string;
  isMobile?: boolean;
  agentWorking?: boolean;
  gatekeeperGone?: boolean;
  branchNameOfSpace?: string;
  previewRead?: ApplyPreviewRead;
  applySpace?: (spaceId: string, request: SpaceApplyRequest) => Promise<ApplyResult>;
  startSpace?: (spaceId: string) => Promise<{ kind: "started" } | { kind: "failed"; failureText: string }>;
  reloadPreview?: (spaceId: string) => void;
  onClose?: () => void;
  defaultAs?: ApplyMode;
  initialAction?: { kind: "applying" | "starting" } | { kind: "refused"; refusal: ClassifiedApplyRefusal } | { kind: "start-failed"; failureText: string };
  testID?: string;
};

const SIZE_UNITS = ["B", "KB", "MB", "GB"];
const META = "text-[12.5px] leading-[18px]";
const LABEL = "text-[13.5px] leading-[20px] text-foreground";
const MUTED = `${META} text-muted-foreground`;
const WARNING = `${META} text-status-warning`;
const ERROR = `${META} text-status-error`;
const PATH_LINE_HEIGHT = 18;
const PATH_LIST_MAX_HEIGHT = 96;

function formatSize(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < SIZE_UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const number = new NumberFormat(currentIntlLocale(), { maximumFractionDigits: unit === 0 ? 0 : 1 }).format(value);
  return `${number} ${SIZE_UNITS[unit]}`;
}

function refusalText(shown: ApplyRefusal): string {
  switch (shown.kind) {
    case "changes_closed": return t("spaces.apply.refused.changesClosed");
    case "part_thrown_away": return t("spaces.apply.refused.partThrownAway");
    case "ignored_in_the_way": return t("spaces.apply.refused.ignoredInTheWay", { path: shown.path });
    case "filtered_in_the_way": return t("spaces.apply.refused.filteredInTheWay");
    case "undecided": return t("spaces.apply.refused.undecided");
    case "partly_applied": return t("spaces.apply.refused.partlyApplied");
    case "nothing_to_apply": return t("spaces.apply.refused.nothingNew");
    case "too_large": return t("spaces.apply.refused.tooLarge");
    case "name_not_allowed": return t("spaces.apply.refused.nameNotAllowed", { path: shown.path });
    case "case_only_rename": return t("spaces.apply.refused.caseOnlyRename", { path: shown.path, other: shown.other });
    case "branch_exists": return t("spaces.apply.branch.exists", { branch: shown.branch });
    case "invalid_branch": return t("spaces.apply.branch.invalid");
    case "not_running": return t("spaces.apply.refused.notRunning");
    case "other": return shown.failureText;
  }
}

function PathList(props: { label: string; reported: SpaceReportedPaths; testID?: string }) {
  const id = (part: string | number) => props.testID ? `${props.testID}-${part}` : undefined;
  return (
    <View class="gap-1">
      <Text testID={id("heading")} class={WARNING}>{props.label}</Text>
      <View role="list" style={{ height: Math.min(scaled(PATH_LIST_MAX_HEIGHT), props.reported.paths.length * textLine(PATH_LINE_HEIGHT)) }}>
        <ScrollableOverlay outerClass="h-full" disableHorizontal>
          {props.reported.paths.map((path, index) => (
            <Text testID={id(index)} class={`${MUTED} truncate font-mono`}>{path}</Text>
          ))}
        </ScrollableOverlay>
      </View>
      {props.reported.count > props.reported.paths.length ? (
        <Text testID={id("more")} class={MUTED}>{t("spaces.apply.morePaths", { count: props.reported.count - props.reported.paths.length })}</Text>
      ) : null}
    </View>
  );
}

function WorkingIcon(props: { testID?: string }) {
  return <Image testID={props.testID} src={icons["loader-4"]} accessibilityElementsHidden class="size-4 shrink-0 tint-current animate-spin motion-reduce:animate-none" />;
}

export function SpaceApplyDialog(props: SpaceApplyDialogProps) {
  const selected = computed(() => {
    const spaceId = props.spaceId;
    return spaceId ? untracked(() => <ApplyDialogFor spaceId={spaceId} options={props} />) : null;
  });
  return () => selected();
}

function ApplyDialogFor({ spaceId, options: props }: { spaceId: string; options: SpaceApplyDialogProps }) {
  const isMobile = () => props.isMobile ?? useUIStore((state) => state.isMobile);
  const focusBranchOnOpen = !isMobile() && props.defaultAs !== "changes"
    && props.previewRead?.kind === "read" && props.previewRead.preview.changedPaths > 0;
  const as = signal<ApplyMode>(props.defaultAs ?? "branch");
  const branch = signal(props.branchNameOfSpace ?? "space");
  const removeAfterwards = signal(!props.agentWorking);
  const applying = signal(props.initialAction?.kind === "applying");
  const starting = signal(props.initialAction?.kind === "starting");
  const refusal = signal<ClassifiedApplyRefusal | null>(props.initialAction?.kind === "refused" ? props.initialAction.refusal : null);
  const startFailure = signal(props.initialAction?.kind === "start-failed" ? props.initialAction.failureText : null);
  let mounted = true;
  cleanup(() => { mounted = false; });

  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const title = () => t("spaces.apply.title", { name: props.name ?? "" });
  const preview = computed(() => props.previewRead?.kind === "read" ? props.previewRead.preview : null);
  const changesClosed = () => preview()?.changesRoute === "closed" || refusal()?.changesClosed === true;
  const chosen = () => changesClosed() ? "branch" : as();
  const nothingChanged = () => preview()?.changedPaths === 0;
  const canApply = () => {
    const value = preview();
    return value !== null && !applying() && !nothingChanged()
      && (chosen() === "branch" ? branch().trim().length > 0 : value.lastApplied === null || value.newPaths !== 0);
  };
  const branchRefusal = computed(() => {
    const value = refusal();
    return value?.kind === "branch_exists" || value?.kind === "invalid_branch" ? value : null;
  });
  const topRefusal = computed(() => {
    const value = refusal();
    if (value && !branchRefusal()) return value;
    const read = props.previewRead;
    return read?.kind === "refused" ? read.refusal : null;
  });

  const close = () => {
    if (!applying()) props.onClose?.();
  };

  const start = async () => {
    if (starting() || !props.startSpace || props.gatekeeperGone) return;
    starting.set(true);
    refusal.set(null);
    startFailure.set(null);
    const result = await props.startSpace(spaceId);
    if (!mounted) return;
    starting.set(false);
    if (result.kind === "failed") startFailure.set(result.failureText);
    else props.reloadPreview?.(spaceId);
  };

  const apply = async () => {
    if (!canApply() || !props.applySpace) return;
    const name = props.name ?? "";
    const request: SpaceApplyRequest = chosen() === "branch"
      ? { as: "branch", branch: branch().trim(), removeAfterwards: removeAfterwards() }
      : { as: "changes", removeAfterwards: removeAfterwards() };
    applying.set(true);
    refusal.set(null);
    const result = await props.applySpace(spaceId, request);
    if (mounted) applying.set(false);
    if (result.kind === "overtaken") return;
    if (result.kind === "refused") {
      if (mounted) refusal.set(result.refusal);
      return;
    }
    const { applied, kept } = result.outcome;
    if (applied.status === "applied" && "branch" in applied) {
      toast.success(t("spaces.apply.done.branch", { branch: applied.branch }));
    } else if (applied.status === "applied") {
      toast.success(applied.appliedPaths === 1
        ? t("spaces.apply.done.changesSingle")
        : t("spaces.apply.done.changesPlural", { count: applied.appliedPaths }));
    }
    if (kept) toast.warning(t("spaces.apply.keptChatsNotSaved", { name }));
    if (mounted) close();
  };

  const changeBranch = (value: string) => {
    branch.set(value);
    if (branchRefusal()) refusal.set(null);
  };

  const option = (mode: ApplyMode, label: () => string, disabled: () => boolean) => {
    const choose = () => {
      if (!disabled()) as.set(mode);
    };
    return (
      <View class={`flex-row items-start gap-2 ${disabled() ? "opacity-50" : "cursor-pointer"}`} focusable={false} onPress={choose}>
        <Radio testID={id(mode)} checked={chosen() === mode} onChange={choose} disabled={disabled()} accessibilityLabel={label()} class="mt-0.5 self-center" />
        <Text testID={id(`${mode}-label`)} class={`${LABEL} min-w-0 shrink`}>{label()}</Text>
      </View>
    );
  };

  const summary = (value: SpaceApplyPreview) => value.changedPaths === 0
    ? t("spaces.apply.summary.none")
    : value.changedPaths === 1
      ? t("spaces.apply.summary.single", { size: formatSize(value.changedBytes) })
      : t("spaces.apply.summary.plural", { count: value.changedPaths, size: formatSize(value.changedBytes) });

  const changesHint = () => {
    const value = preview();
    if (!value) return null;
    if (changesClosed()) return t("spaces.apply.changes.closed");
    if (value.newPathsUndecided) return t("spaces.apply.changes.undecided");
    if (value.lastApplied === null || value.newPaths === null) return null;
    if (value.newPaths === 0) return t("spaces.apply.changes.nothingSinceLast");
    return value.newPaths === 1
      ? t("spaces.apply.changes.sinceLastSingle")
      : t("spaces.apply.changes.sinceLastPlural", { count: value.newPaths });
  };

  const body = () => (
    <View class="gap-4 text-start">
      {props.agentWorking ? <Text testID={id("agent-working")} class={WARNING}>{t("spaces.apply.agentWorking")}</Text> : null}
      {topRefusal() ? (
        <View class="gap-2">
          <Text testID={id("refusal")} class={ERROR}>{(() => {
            const shown = topRefusal();
            return !shown ? "" : shown.kind === "not_running" && props.gatekeeperGone
              ? t("spaces.failure.gatekeeperGone")
              : refusalText(shown);
          })()}</Text>
          {(() => {
            const shown = topRefusal();
            return shown?.kind === "part_thrown_away" ? (
              <PathList label={t("spaces.apply.refused.partThrownAwayFiles")} reported={shown.stillThere} testID={id("still-there")} />
            ) : null;
          })()}
          {startFailure() ? <Text testID={id("start-failure")} class={ERROR}>{startFailure()}</Text> : null}
          {topRefusal()?.kind === "not_running" && !props.gatekeeperGone ? (
            <Button testID={id("start")} variant="outline" size="xs" onPress={() => void start()} disabled={starting()} class={`self-start gap-1.5 ${starting() ? "px-1.5" : ""}`} accessibilityLabel={t("spaces.actions.start")}>
              {starting() ? <WorkingIcon testID={id("starting")} /> : null}
              <Text>{t("spaces.actions.start")}</Text>
            </Button>
          ) : null}
        </View>
      ) : null}
      {(!props.previewRead || props.previewRead.kind === "reading") ? (
        <View class={`flex-row items-center gap-2 ${MUTED}`}>
          <Spinner class="h-3.5 w-3.5" />
          <Text testID={id("loading")}>{t("spaces.apply.loading")}</Text>
        </View>
      ) : null}
      {preview() ? (
        <>
          <View class="gap-1">
            <Text testID={id("summary")} class={LABEL}>{(() => { const value = preview(); return value ? summary(value) : ""; })()}</Text>
            {nothingChanged() ? null : <Text testID={id("diff-hint")} class={MUTED}>{t("spaces.apply.summary.diffHint")}</Text>}
          </View>
          {(() => {
            const reported = preview()?.nestedRepositories;
            return reported && reported.count > 0 ? <PathList label={t("spaces.apply.warning.nestedRepositories")} reported={reported} testID={id("nested")} /> : null;
          })()}
          {(() => {
            const reported = preview()?.unmerged;
            return reported && reported.count > 0 ? <PathList label={t("spaces.apply.warning.unmerged")} reported={reported} testID={id("unmerged")} /> : null;
          })()}
          {nothingChanged() ? null : (
            <>
              <View class="gap-2">
                {option("branch", () => t("spaces.apply.as.branch"), () => false)}
                <View class="gap-1 ps-6">
                  <Input testID={id("branch-name")} value={branch()} onChange={changeBranch} autoFocus={focusBranchOnOpen} class="max-w-sm" inputClass={`font-mono ${isMobile() ? "" : "text-[13.5px]"}`} label={t("spaces.apply.branch.label")} disabled={chosen() !== "branch"} />
                  {chosen() === "branch" && branchRefusal() ? (
                    <Text testID={id("branch-error")} class={ERROR}>{(() => { const value = branchRefusal(); return value ? refusalText(value) : ""; })()}</Text>
                  ) : null}
                </View>
                {option("changes", () => t("spaces.apply.as.changes"), changesClosed)}
                {changesHint() ? <Text testID={id("changes-hint")} class={`ps-6 ${!changesClosed() && preview()?.newPathsUndecided ? WARNING : MUTED}`}>{changesHint()}</Text> : null}
              </View>
              <View class="flex-row cursor-pointer items-center gap-2" focusable={false} onPress={() => removeAfterwards.set(!removeAfterwards())}>
                <Checkbox testID={id("remove")} checked={removeAfterwards()} onChange={(value) => removeAfterwards.set(value)} ariaLabel={t("spaces.apply.removeAfterwards")} />
                <Text testID={id("remove-label")} class={`${LABEL} min-w-0 shrink`}>{t("spaces.apply.removeAfterwards")}</Text>
              </View>
            </>
          )}
        </>
      ) : null}
    </View>
  );

  const applyLabel = () => applying() ? t("spaces.apply.applying") : t("spaces.apply.confirm");
  const footer = (
    <View class="w-full flex-row items-center justify-end gap-2" style={{ direction: direction() }}>
      <Button testID={id("cancel")} variant="outline" size="sm" onPress={close} disabled={applying()} label={t("spaces.apply.cancel")} />
      <Button testID={id("apply")} size="sm" onPress={() => void apply()} disabled={!canApply()} class={`gap-1.5 ${applying() ? "px-2" : ""}`} accessibilityLabel={applyLabel()}>
        {applying() ? <WorkingIcon testID={id("applying")} /> : null}
        <Text>{applyLabel()}</Text>
      </Button>
    </View>
  );

  return () => isMobile() ? (
    <MobileOverlayPanel open title={title()} onClose={close} closeLabel={t("dialog.common.actions.close")} footer={footer}>
      <View class="px-3 pb-4 pt-1" style={{ direction: direction() }}>{body()}</View>
    </MobileOverlayPanel>
  ) : (
    <Dialog open onOpenChange={(next) => { if (!next) close(); }}>
      <DialogContent testID={props.testID} backdropTestID={id("backdrop")} class="max-w-md" role="dialog" layerStyle={{ direction: direction() }} closeOnEscape={!applying()} closeOnBackdropPress={!applying()}>
        <DialogHeader>
          <DialogTitle testID={id("title")}>{title()}</DialogTitle>
        </DialogHeader>
        <InputEscapeAction.Provider value={close}>{body()}</InputEscapeAction.Provider>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
