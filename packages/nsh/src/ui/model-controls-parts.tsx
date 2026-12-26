import { Text, View } from "nsh";

import { agentLabel } from "@/lib/agentLabel";
import type { Agent } from "@/lib/opencode/model";
import { OPENCODE_TOOLS } from "@/lib/opencode/tools";
import { getEditModeColors } from "@/lib/permissions/editModeColors";
import type { EditPermissionMode } from "@/stores/types/sessionTypes";

import { t } from "../lib/i18n";
import { TooltipLabelWithShortcut } from "./action-toolbar/action-toolbar";
import { cx } from "./class-names";
import { Icon, type IconName } from "./icon";
import { summarizePermission } from "./model-controls-model";
import { agentSampling } from "./model-controls.format";
import { rowTooltip } from "./row-tooltip";
import { Spinner } from "./spinner";

export type MetaIcon = { key: string; icon: IconName; label: string };
export function IconBadge(props: { icon: IconName; label: string }) {
  return (
    <View role="image" accessibilityLabel={props.label} tooltip={rowTooltip(props.label)} class="size-5 items-center justify-center rounded-xl bg-muted/60 text-muted-foreground">
      <Icon name={props.icon} class="size-3.5" />
    </View>
  );
}

function EditModeIcon(props: { mode: EditPermissionMode; class?: string }) {
  const colors = () => getEditModeColors(props.mode);
  const tone = () => {
    const text = colors()?.text;
    const token = text ? /^var\(--([\w-]+)\)$/.exec(text)?.[1] : undefined;
    return token ? `text-${token}` : "text-foreground";
  };
  const name = (): IconName =>
    props.mode === "full" ? "pencil-ai" : props.mode === "allow" ? "checkbox-circle" : props.mode === "deny" ? "close-circle" : "question";
  return <Icon name={name()} class={`shrink-0 ${tone()} ${props.class ?? ""}`} />;
}

export function ReadinessMark(props: { unavailable: boolean; class: string }) {
  return <>{props.unavailable ? <Icon name="error-warning" class={props.class} /> : <Spinner class={props.class} />}</>;
}

export function MetaRow(props: { label: string; value: string; labelClass?: string }) {
  return (
    <View class="flex-row items-center justify-between gap-3">
      <Text class={`text-[12.5px] leading-[18px] font-medium text-muted-foreground ${props.labelClass ?? ""}`}>{props.label}</Text>
      <Text class="text-[12.5px] leading-[18px] font-medium text-foreground">{props.value}</Text>
    </View>
  );
}

export function SectionTitle(props: { children: string }) {
  return <Text class="text-[12.5px] leading-[18px] font-semibold uppercase tracking-wide text-muted-foreground">{props.children}</Text>;
}

// `inMenu`: the desktop dropdown item colors every icon without its own text-* class muted, and the star
// icon carries none, so the filled star stays gray there; the mobile sheet row has no such rule.
export function AgentFavoriteToggle(props: { favorite: boolean; onToggle: () => void; inMenu?: boolean; class?: string; testID?: string }) {
  const label = () => (props.favorite ? t("chat.modelControls.removeFromFavorites") : t("chat.modelControls.agentFavoriteAdd"));
  return (
    <View
      testID={props.testID}
      role="button"
      accessibilityLabel={label()}
      accessibilityState={{ pressed: props.favorite }}
      tooltip={rowTooltip(label())}
      onPress={() => props.onToggle()}
      class={cx(
        "size-5 shrink-0 items-center justify-center rounded",
        props.inMenu ? "text-muted-foreground" : cx("hover:text-primary/80", props.favorite ? "text-primary" : "text-muted-foreground"),
        props.class,
      )}
    >
      <Icon name={props.favorite ? "star-fill" : "star"} class="size-3.5" />
    </View>
  );
}

export function AgentDetails(props: { agent: Agent; shortcut?: string }) {
  const agent = () => props.agent;
  const temperature = () => agentSampling(agent(), "temperature");
  const topP = () => agentSampling(agent(), "topP");
  const hasModelConfig = () => Boolean(agent().model?.providerID && agent().model?.id);
  const hasSampling = () => temperature() !== undefined || topP() !== undefined;
  const modeLabel = () =>
    agent().mode === "primary"
      ? t("chat.modelControls.modeValue.primary")
      : agent().mode === "subagent"
        ? t("chat.modelControls.modeValue.subagent")
        : agent().mode === "all"
          ? t("chat.modelControls.modeValue.all")
          : t("chat.modelControls.modeValue.none");
  const permission = (labelKey: "chat.modelControls.edit" | "chat.modelControls.bash" | "chat.modelControls.webFetch", name: string) => {
    const summary = summarizePermission(agent(), name);
    return (
      <View class="flex-row items-center gap-3">
        <Text class="w-16 text-[12.5px] leading-[18px] text-muted-foreground">{t(labelKey)}</Text>
        <View class="flex-row items-center gap-1.5">
          <EditModeIcon mode={summary.mode} class="size-3.5" />
          <Text class="w-12 text-[12.5px] leading-[18px] font-medium text-foreground">{summary.label}</Text>
        </View>
      </View>
    );
  };
  return (
    <View class="min-w-[200px] flex-col gap-2.5">
      <View class="flex-col gap-0.5">
        <View class="text-[12px] leading-[17px] font-semibold text-foreground">
          <TooltipLabelWithShortcut label={agentLabel(agent(), t)} shortcut={props.shortcut} />
        </View>
        {agent().description ? <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{agent().description ?? ""}</Text> : null}
      </View>
      <View class="flex-col gap-1">
        <SectionTitle>{t("chat.modelControls.mode")}</SectionTitle>
        <Text class="text-[12.5px] leading-[18px] text-foreground">{modeLabel()}</Text>
      </View>
      {hasModelConfig() || hasSampling() ? (
        <View class="flex-col gap-1">
          <SectionTitle>{t("chat.modelControls.model")}</SectionTitle>
          {hasModelConfig() ? (
            <Text class="text-[12.5px] leading-[18px] text-foreground">{`${agent().model?.providerID ?? ""} / ${agent().model?.id ?? ""}`}</Text>
          ) : (
            <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.modeValue.none")}</Text>
          )}
          {hasSampling() ? (
            <View class="mt-0.5 flex-col gap-0.5">
              {temperature() !== undefined ? <MetaRow label={t("chat.modelControls.temperature")} value={String(temperature())} /> : null}
              {topP() !== undefined ? <MetaRow label={t("chat.modelControls.topP")} value={String(topP())} /> : null}
            </View>
          ) : null}
        </View>
      ) : null}
      <View class="flex-col gap-1">
        <SectionTitle>{t("chat.modelControls.permissions")}</SectionTitle>
        {permission("chat.modelControls.edit", "edit")}
        {permission("chat.modelControls.bash", OPENCODE_TOOLS.shell)}
        {permission("chat.modelControls.webFetch", OPENCODE_TOOLS.webfetch)}
      </View>
      {agent().system && agent().system?.trim() ? (
        <View class="flex-row items-center justify-between gap-3">
          <Text class="text-[12.5px] leading-[18px] text-muted-foreground">{t("chat.modelControls.customPrompt")}</Text>
          <Icon name="checkbox-circle" class="size-4 text-foreground" />
        </View>
      ) : null}
    </View>
  );
}
