import { Image, Text, View } from "nsh";

import type { ChangeIdPreflight } from "@/components/views/git/changeIdPreflight";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { Checkbox } from "./checkbox";
import { icons } from "./icons";
import { Input } from "./input/input";
import { Tooltip as ButtonTooltip, TooltipContent } from "./tooltip";

export type ReviewPushFieldsProps = {
  preflight: ChangeIdPreflight | null;
  topic: string;
  onTopicChange: (topic: string) => void;
  hashtags: string;
  onHashtagsChange: (hashtags: string) => void;
  wip: boolean;
  onWipChange: (wip: boolean) => void;
  privateChange: boolean;
  onPrivateChange: (privateChange: boolean) => void;
  onAddChangeId?: () => void;
  disabled: boolean;
  testID?: string;
};

const MICRO = "text-[12px] leading-[17px]";
const CAPTION = `${MICRO} text-muted-foreground`;

function ReviewOption(props: {
  testID?: string;
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <View
      testID={props.testID}
      class="max-w-full cursor-pointer flex-row items-center gap-2 text-[12.5px] leading-[18px] text-foreground"
      focusable={false}
      disabled={props.disabled}
      onPress={() => props.onChange(!props.checked)}
    >
      <Checkbox
        testID={props.testID && `${props.testID}-checkbox`}
        checked={props.checked}
        onChange={props.onChange}
        disabled={props.disabled}
        ariaLabel={props.label}
      />
      <Text class="min-w-0 shrink">{props.label}</Text>
    </View>
  );
}

export function ReviewPushFields(props: ReviewPushFieldsProps) {
  const id = (part: string) => props.testID && `${props.testID}-${part}`;
  const ready = () => props.preflight?.status === "ready" ? props.preflight : null;
  const subject = () => ready()?.subject;
  const canAdd = () => ready()?.missing === "tip" && ready()?.commits !== 0 && props.onAddChangeId !== undefined;
  const notice = () => {
    const result = ready();
    if (result?.commits === 0) {
      return <Text class="min-w-0 shrink text-muted-foreground">{t("gitView.change.push.nothingToPush")}</Text>;
    }
    if (result?.missing === "tip") {
      return <Text class="min-w-0 flex-1 text-status-warning">{t("gitView.change.changeId.missingTip")}</Text>;
    }
    if (result?.missing === "many") {
      return <Text class="min-w-0 shrink text-status-warning">{t("gitView.change.changeId.missingMany", { count: result.missingCount })}</Text>;
    }
    if (props.preflight?.status === "error") {
      return <Text class="min-w-0 shrink text-status-error-text">{t("gitView.change.push.readFailed")}</Text>;
    }
    return null;
  };

  return (
    <View testID={props.testID} class="min-w-0 flex-col gap-3">
      <View class="flex-col gap-1">
        <Text testID={id("subject-label")} class={CAPTION}>{t("gitView.change.push.subject")}</Text>
        <View
          testID={id("subject")}
          class="min-h-5 min-w-0"
          tooltip={subject() ? <TooltipContent delay={500}><Text>{subject()}</Text></TooltipContent> : undefined}
        >
          {subject() != null ? (
            <Text class="min-w-0 truncate text-[13.5px] leading-[20px] text-foreground">{subject()}</Text>
          ) : props.preflight?.status === "loading" ? (
            <Image testID={id("loading")} src={icons["loader-4"]} accessibilityElementsHidden class="size-3.5 animate-spin text-muted-foreground tint-current" />
          ) : null}
        </View>
        <Text testID={id("subject-hint")} class={CAPTION}>{t("gitView.change.push.subjectHint")}</Text>
      </View>
      <View class="flex-col gap-3">
        <View class="flex-col gap-1">
          <Text testID={id("topic-label")} class={CAPTION}>{t("gitView.change.push.topic")}</Text>
          <Input
            testID={id("topic")}
            label={t("gitView.change.push.topic")}
            value={props.topic}
            onChange={props.onTopicChange}
            placeholder={t("gitView.change.push.optional")}
            disabled={props.disabled}
          />
        </View>
        <View class="flex-col gap-1">
          <Text testID={id("hashtags-label")} class={CAPTION}>{t("gitView.change.push.hashtags")}</Text>
          <Input
            testID={id("hashtags")}
            label={t("gitView.change.push.hashtags")}
            value={props.hashtags}
            onChange={props.onHashtagsChange}
            placeholder={t("gitView.change.push.hashtagsPlaceholder")}
            disabled={props.disabled}
          />
        </View>
      </View>
      <View class="flex-row flex-wrap items-center gap-x-4 gap-y-2">
        <ReviewOption
          testID={id("wip")}
          label={t("gitView.change.push.wip")}
          checked={props.wip}
          disabled={props.disabled}
          onChange={props.onWipChange}
        />
        <ReviewOption
          testID={id("private")}
          label={t("gitView.change.push.private")}
          checked={props.privateChange}
          disabled={props.disabled}
          onChange={props.onPrivateChange}
        />
      </View>
      <View testID={id("notice")} class={`min-h-7 flex-row items-center gap-2 ${MICRO}`}>
        {notice()}
        {canAdd() ? (
          <ButtonTooltip
            testID={id("add-tooltip")}
            triggerClass="shrink-0"
            sideOffset={8}
            content={<Text>{t("contextTooltips.git.addChangeId")}</Text>}
          >
            <Button
              testID={id("add")}
              size="xs"
              variant="outline"
              label={t("gitView.change.changeId.add")}
              onPress={props.onAddChangeId}
              disabled={props.disabled}
            />
          </ButtonTooltip>
        ) : null}
      </View>
    </View>
  );
}
