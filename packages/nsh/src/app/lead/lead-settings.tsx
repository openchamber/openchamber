import { Text, View, windowSize } from "nsh";
import { Popover } from "nsh/base";

import type { OverviewState } from "@/components/chat/column/useOverview";

import { t } from "../../lib/i18n";
import { Button } from "../../ui/button";
import { cx } from "../../ui/class-names";
import { DROPDOWN_MENU_POPUP_CLASS, DROPDOWN_MENU_POPUP_ENDING_CLASS, DROPDOWN_MENU_POPUP_STARTING_CLASS } from "../../ui/dropdown-menu/dropdown-menu";
import { Icon } from "../../ui/icon";
import { LEAD_LABEL, LEAD_META } from "../../ui/lead-section";
import { Spinner } from "../../ui/spinner";
import { Switch } from "../../ui/switch";
import { leadDate } from "./lead-date";

export function LeadSettings(props: { overview: OverviewState; testID?: string }) {
  const label = () => t("sessions.sidebar.footer.actions.settings");
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const saving = () => props.overview.busy === "strategy";
  return (
    <Popover
      open={props.overview.settingsOpen}
      onOpenChange={({ open }) => props.overview.setSettingsOpen(open)}
      placement="bottom"
      align="end"
      offset={6}
      margin={8}
      popupClass={`${DROPDOWN_MENU_POPUP_CLASS} p-3`}
      popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
      popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
      trigger={(
        <Button testID={props.testID} size="sm" variant="ghost" class="shrink-0" accessibilityLabel={label()}
          pressed={props.overview.settingsOpen} tooltip={<Text>{label()}</Text>}>
          <Icon name="settings-3" class="size-4" />
        </Button>
      )}
    >
      <View testID={id("popup")} role="dialog" accessibilityLabel={label()} style={{ width: Math.min(288, windowSize().width - 16) - 24 }}>
        <If when={props.overview.data}>
          {(data) => (
            <>
              <View class="min-h-9 flex-row items-center justify-between gap-3">
                <Text class={cx(LEAD_LABEL, "min-w-0 flex-1 text-foreground")}>{t("lead.review")}</Text>
                <Switch testID={id("review")} label={t("lead.review")} checked={data().strategy.enabled} disabled={saving()} loading={saving()}
                  onChange={(enabled) => void props.overview.run({ enabled })} />
              </View>
              <Text class={cx(LEAD_META, "text-muted-foreground")}>{t("lead.reviewHint")}</Text>
              <If when={data().strategy.running}><Spinner class="mt-1 size-3.5" /></If>
              <If when={data().strategy.running ? null : data().strategy.lastReviewAt}>
                {(at) => <Text class={cx(LEAD_META, "mt-1 text-muted-foreground")}>{leadDate(at())}</Text>}
              </If>
            </>
          )}
        </If>
        <If when={!props.overview.data && !props.overview.failed}><Spinner class="size-3.5" /></If>
        <If when={props.overview.failed || props.overview.data?.strategy.error}>
          <View accessibilityLiveRegion="polite" class="flex-row items-center gap-2">
            <Text class={cx(LEAD_META, "min-w-0 flex-1 text-muted-foreground")}>{t("lead.stale")}</Text>
            <If when={props.overview.failed}>
              <Button size="xs" variant="outline" label={t("contextPanel.preview.actions.retry")} onPress={() => props.overview.reload()} />
            </If>
          </View>
        </If>
      </View>
    </Popover>
  );
}
