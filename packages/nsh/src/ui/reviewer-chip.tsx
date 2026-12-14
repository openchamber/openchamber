import { computed, Image, signal, Text, View } from "nsh";

import type { RepositoryReferenceReviewer } from "@/lib/api/types";
import type { ReviewerStateValue } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import type { I18nKey } from "../lib/i18n";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { TooltipContent } from "./tooltip";

export type ReviewerPersonProps = {
  person: RepositoryReferenceReviewer;
  avatarBroken?: boolean;
  testID?: string;
};

export type ReviewerStateProps = ReviewerPersonProps & { state?: ReviewerStateValue };

const AVATAR = "size-4 shrink-0 rounded-full";

export function ReviewerPerson(props: ReviewerPersonProps) {
  const avatarUrl = computed(() => props.person.avatarUrl);
  const avatar = computed(() => {
    const src = avatarUrl();
    return src ? { src, failed: signal(false) } : null;
  });
  const portrait = () => {
    const image = avatar();
    if (!image) return null;
    const id = props.testID ? `${props.testID}-avatar` : undefined;
    return props.avatarBroken || image.failed() ? (
      <View testID={id} class={`${AVATAR} items-center justify-center bg-surface-muted text-[10px] leading-[10px]`}>
        <Text>{props.person.login.slice(0, 1).toUpperCase()}</Text>
      </View>
    ) : (
      <Image
        testID={id}
        src={image.src}
        accessibilityElementsHidden
        class={`${AVATAR} object-fill`}
        onError={() => image.failed.set(true)}
      />
    );
  };
  return (
    <View testID={props.testID} class="min-w-0 shrink flex-row items-center gap-1.5">
      {portrait()}
      <Text testID={props.testID ? `${props.testID}-login` : undefined} role="text" class="min-w-0 shrink truncate">
        {props.person.login}
      </Text>
    </View>
  );
}

const REVIEWER_STATE = {
  approved: { icon: "checkbox-circle", class: "text-status-success bg-reviewer-success", label: "references.picker.preview.reviewer.approved" },
  changes_requested: { icon: "error-warning", class: "text-status-error bg-reviewer-error", label: "references.picker.preview.reviewer.changesRequested" },
  commented: { icon: "chat-3", class: "text-status-info bg-reviewer-info", label: "references.picker.preview.reviewer.commented" },
  pending: { icon: "time", class: "text-muted-foreground bg-reviewer-muted", label: "references.picker.preview.reviewer.pending" },
  dismissed: { icon: "eye-off", class: "text-muted-foreground bg-reviewer-muted", label: "references.picker.preview.reviewer.dismissed" },
} satisfies Record<ReviewerStateValue, { icon: IconName; class: string; label: I18nKey }>;

export function ReviewerState(props: ReviewerStateProps) {
  return () => {
    const state = props.state;
    if (!state) return <ReviewerPerson person={props.person} avatarBroken={props.avatarBroken} testID={props.testID} />;
    const marker = REVIEWER_STATE[state];
    const label = () => t(marker.label);
    return (
      <View
        testID={props.testID}
        class={`min-w-0 shrink flex-row items-center gap-1${state === "dismissed" ? " text-muted-foreground" : ""}`}
        tooltip={<TooltipContent delay={500}><Text>{label()}</Text></TooltipContent>}
      >
        <ReviewerPerson person={props.person} avatarBroken={props.avatarBroken} testID={props.testID ? `${props.testID}-person` : undefined} />
        <View
          testID={props.testID ? `${props.testID}-marker` : undefined}
          accessible
          role="text"
          accessibilityLabel={label()}
          class={`size-4 shrink-0 items-center justify-center rounded-full ${marker.class}`}
        >
          <Icon name={marker.icon} class="size-3" />
        </View>
      </View>
    );
  };
}
