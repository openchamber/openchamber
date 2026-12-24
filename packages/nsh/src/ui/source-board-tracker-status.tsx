import { effect, signal, Text, token, untracked, View } from "nsh";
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

function stateIcon(category: TrackerItemSummary["state"]) {
  const look = trackerStateGlyph(category?.category);
  switch (look.icon) {
    case "record-circle": return { icon: look.icon, color: token("pr-open") };
    case "checkbox-circle": return { icon: look.icon, color: token("pr-merged") };
    case "close-circle": return { icon: look.icon, color: token("pr-closed") };
    default: return { icon: "checkbox-blank-circle" as const, color: token("surface-muted-foreground") };
  }
}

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

  return () => {
    const item = props.item;
    const label = item.state?.name;
    if (!label) return null;
    const look = stateIcon(item.state);
    const result = loaded();
    const current = item.state?.id;
    if (!result || !canUpdate() || result.tracker !== props.tracker || !sameScope(result.scope, scope()) || result.states.length === 0 || !current) {
      return <View testID={props.testID} class="self-start"><StatePill icon={look.icon} color={look.color} label={label} /></View>;
    }

    return (
      <View testID={props.testID} class="self-start">
        <Tooltip side="bottom" triggerClass="shrink-0" content={<Text>{t("contextTooltips.tracker.changeStatus")}</Text>}>
          <DropdownMenu
            align="start"
            contentClass="w-56"
            trigger={(
              <View
                testID={part(props.testID, "status")} role="button" disabled={updating()}
                accessibilityLabel={t("sourceBoard.tracker.statusAria", { status: label })}
                class="shrink-0 rounded-full pb-px transition-opacity hover:opacity-85 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                <StatePill icon={look.icon} color={look.color} label={label} trailing={(
                  <Icon name={updating() ? "loader-4" : "arrow-down-s"} class={updating() ? "size-3.5 animate-spin" : "size-3.5 opacity-70"} />
                )} />
              </View>
            )}
          >
            <DropdownMenuRadioGroup value={current} onValueChange={(value) => void update(value)}>
              {result.states.map((state) => (
                <DropdownMenuRadioItem
                  testID={part(props.testID, `state-${state.id}`)}
                  value={state.id} label={state.name} closeOnSelect
                />
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenu>
        </Tooltip>
      </View>
    );
  };
}
