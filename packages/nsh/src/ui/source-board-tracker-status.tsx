import { computed, effect, signal, Text, untracked, View } from "nsh";
import type { RuntimeAPIs, TrackerItemSummary, TrackerWorkflowState } from "@/lib/api/types";
import { isExtensionTrackerId } from "@/lib/trackers/extension";
import { trackerStateCategoryRank, trackerStateGlyph } from "@/lib/trackers/stateLook";

import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { StatePill } from "./reference-preview";
import { toast } from "./toast";
import { Tooltip } from "./tooltip";
import { t } from "../lib/i18n";

type Trackers = Pick<NonNullable<RuntimeAPIs["trackers"]>, "states" | "updateState">;

export type SourceBoardTrackerStatusProps = {
  item: TrackerItemSummary;
  onChanged: () => void;
  tracker?: Trackers;
  stateUpdate?: boolean;
  compareNames?: (left: string, right: string) => number;
  testID?: string;
};

type WorkflowScope = { provider: string; instance: string | undefined; container: string | null };
type Loaded = { scope: WorkflowScope; tracker: Trackers; states: TrackerWorkflowState[] };

const scopeOf = (item: TrackerItemSummary): WorkflowScope => ({
  provider: item.provider,
  instance: item.instance,
  container: item.container?.id ?? null,
});
const sameScope = (left: WorkflowScope, right: WorkflowScope) =>
  left.provider === right.provider && left.container === right.container && left.instance?.toLowerCase() === right.instance?.toLowerCase();

const part = (id: string | undefined, name: string) => id ? `${id}-${name}` : undefined;

const GLYPH_TEXT = {
  "record-circle": "text-pr-open",
  "checkbox-circle": "text-pr-merged",
  "close-circle": "text-pr-closed",
  "checkbox-blank-circle": "text-surface-muted-foreground",
} as const;

const glyphText = (icon: string) => Object.entries(GLYPH_TEXT).find(([name]) => name === icon)?.[1] ?? GLYPH_TEXT["checkbox-blank-circle"];

export function SourceBoardTrackerStatus(props: SourceBoardTrackerStatusProps) {
  const loaded = signal<Loaded | null>(null);
  const updating = signal(false);
  const scope = () => scopeOf(props.item);
  const canUpdate = () => props.stateUpdate === true
    && (props.item.instance !== undefined || !isExtensionTrackerId(props.item.provider));

  effect(() => {
    const owner = scope();
    const { provider, instance, container } = owner;
    const tracker = props.tracker;
    const compareNames = props.compareNames ?? ((left: string, right: string) => left.localeCompare(right));
    if (!canUpdate() || !container || !tracker) return;
    let cancelled = false;
    void untracked(() => tracker.states(provider, container, instance)
      .then((result) => {
        if (cancelled || !result.connected) return;
        const states = [...result.states].sort((left, right) => (
          trackerStateCategoryRank(left.category) - trackerStateCategoryRank(right.category)
          || left.position - right.position
          || compareNames(left.name, right.name)
        ));
        loaded.set({ scope: owner, tracker, states });
      })
      .catch(() => undefined));
    return () => { cancelled = true; };
  });

  const update = async (stateId: string) => {
    const item = props.item;
    const tracker = props.tracker;
    if (!tracker || !canUpdate() || stateId === item.state?.id || updating()) return;
    const onChanged = props.onChanged;
    updating.set(true);
    try {
      const result = await tracker.updateState(item.provider, item.instance
        ? { id: item.id, stateId, instance: item.instance }
        : { id: item.id, stateId });
      if (!result.connected || !result.item) {
        toast.error(t("sourceBoard.toast.statusUpdateFailed"));
        return;
      }
      toast.success(t("sourceBoard.toast.statusUpdated"));
      onChanged();
    } catch (error) {
      toast.error(t("sourceBoard.toast.statusUpdateFailed"), { description: error instanceof Error ? error.message : String(error) });
    } finally {
      updating.set(false);
    }
  };

  const label = () => props.item.state?.name;
  const look = () => trackerStateGlyph(props.item.state?.category);
  const states = () => {
    const result = loaded();
    if (!result || !canUpdate() || !props.item.state?.id || result.tracker !== props.tracker || !sameScope(result.scope, scope())) return [];
    return result.states;
  };
  const editable = computed(() => states().length > 0);

  return (
    <If when={Boolean(label())}>
      <View testID={props.testID} class="self-start">
        <If when={editable()} else={<View class="max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:justify-center"><StatePill icon={look().icon} color={look().color} label={label() ?? ""} /></View>}>
          <Tooltip side="bottom" triggerClass="shrink-0" content={<Text>{t("contextTooltips.tracker.changeStatus")}</Text>}>
            <DropdownMenu
              align="start"
              contentClass="w-56"
              trigger={(
                <View
                  testID={part(props.testID, "status")} role="button" disabled={updating()}
                  accessibilityLabel={t("sourceBoard.tracker.statusAria", { status: label() ?? "" })}
                  class="max-[1025px]:pointer-coarse:min-h-9 max-[1025px]:pointer-coarse:justify-center shrink-0 rounded-full pb-px transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
                >
                  <StatePill icon={look().icon} color={look().color} label={label() ?? ""} trailing={(
                    <Icon name={updating() ? "loader-4" : "arrow-down-s"} class={updating() ? "size-3.5 animate-spin" : "size-3.5 opacity-70"} />
                  )} />
                </View>
              )}
            >
              <DropdownMenuRadioGroup value={props.item.state?.id ?? null} onValueChange={(value) => void update(value)}>
                <Each of={states()} key={(state) => state.id}>
                  {(state) => (
                    <DropdownMenuRadioItem
                      testID={part(props.testID, `state-${state().id}`)}
                      value={state().id}
                      leading={<Icon name={trackerStateGlyph(state().category).icon} class={`mt-0.5 size-3.5 ${glyphText(trackerStateGlyph(state().category).icon)}`} />}
                      label={state().name}
                      closeOnSelect
                    />
                  )}
                </Each>
              </DropdownMenuRadioGroup>
            </DropdownMenu>
          </Tooltip>
        </If>
      </View>
    </If>
  );
}
