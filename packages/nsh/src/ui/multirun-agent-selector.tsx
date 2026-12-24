import { computed, effect, Text, untracked } from "nsh";

import { isPrimaryMode } from "@/components/chat/mobileControlsUtils";
import { agentLabel } from "@/lib/agentLabel";
import { useConfigStore } from "@/stores/useConfigStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { cx } from "./class-names";
import { Select } from "./select";

export type AgentSelectorProps = {
  value: string;
  onChange: (agentName: string) => void;
  className?: string;
  disabled?: boolean;
  id?: string;
  portalToBody?: boolean;
  testID?: string;
};

export function AgentSelector(props: AgentSelectorProps) {
  const catalog = select(useConfigStore, (state) => state.agents);
  const getVisibleAgents = select(useConfigStore, (state) => state.getVisibleAgents);
  const loadAgents = select(useConfigStore, (state) => state.loadAgents);
  const currentAgentName = select(useConfigStore, (state) => state.currentAgentName);
  const agents = computed(() => {
    catalog();
    return getVisibleAgents()();
  });
  const agentCount = computed(() => agents().length);
  const selectableAgents = computed(() => agents().filter((agent) => isPrimaryMode(agent.mode)));
  const options = computed(() => selectableAgents().map((agent) => ({
    value: agent.name,
    title: agentLabel(agent, t),
  })));

  effect(() => {
    const count = agentCount();
    const load = loadAgents();
    if (count === 0) untracked(() => { void load(); });
  });

  effect(() => {
    const value = props.value.trim();
    const disabled = props.disabled;
    const onChange = props.onChange;
    const candidates = selectableAgents();
    const preferred = currentAgentName()?.trim();
    if (disabled || (value && candidates.some((agent) => agent.name === value))) return;
    const next = preferred && candidates.some((agent) => agent.name === preferred)
      ? preferred
      : candidates[0]?.name;
    if (next) untracked(() => onChange(next));
  });

  const value = () => props.value.trim() ? props.value : null;
  const placeholder = () => t("multirun.agentSelector.placeholder");
  const title = () => options().find((option) => option.value === value())?.title ?? value()?.trim() ?? placeholder();

  return (
    <Select
      testID={props.testID ?? props.id}
      portalToBody={props.portalToBody}
      options={options()}
      value={value()}
      onValueChange={(next) => props.onChange(next)}
      placeholder={placeholder()}
      label={title()}
      disabled={props.disabled}
      triggerClass={cx("max-w-full", props.className)}
      renderValue={() => (
        <Text class={`min-w-0 shrink truncate ${value() === null ? "text-muted-foreground" : "text-foreground"}`}>
          {title()}
        </Text>
      )}
      renderOption={(option) => <Text class="whitespace-nowrap">{option.title}</Text>}
      fitContent
    />
  );
}
