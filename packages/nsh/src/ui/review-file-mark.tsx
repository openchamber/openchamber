import { computed, Text, View } from "nsh";

import type { ChangeRequestReview } from "@/components/review/useChangeRequestReview";
import type { ReviewPerson } from "@/lib/source-control/types";

import { t } from "../lib/i18n";
import { ChangeReviewContext } from "./change-review";
import { Icon } from "./icon";
import { ReviewAvatar } from "./review-cards";
import { TooltipContent } from "./tooltip";

export type ReviewFileMarkProps = {
  path: string;
  review?: Pick<ChangeRequestReview, "state" | "readFailed"> | null;
  testID?: string;
};

const MAX_AVATARS = 3;

export function ReviewFileMark(props: ReviewFileMarkProps) {
  const shared = ChangeReviewContext();
  const review = () => props.review === undefined ? shared() : props.review;
  const unavailable = () => review()?.readFailed === true && !review()?.state;
  const mark = computed(() => {
    const state = review()?.state;
    const path = props.path;
    const people = new Map<string, ReviewPerson | null>();
    let count = 0;

    for (const comment of state?.draft?.comments ?? []) {
      if (comment.path !== path) continue;
      people.set(comment.author?.login ?? "", comment.author);
      count++;
    }

    for (const thread of state?.threads ?? []) {
      if (thread.path !== path || thread.resolved || thread.outdated === true) continue;
      const author = thread.comments[0]?.author ?? null;
      people.set(author?.login ?? "", author);
      count++;
    }

    return { count, avatars: [...people.entries()].slice(0, MAX_AVATARS) };
  });
  const label = () => {
    if (unavailable()) return t("review.threadsUnavailable");
    const { count } = mark();
    return t(count === 1 ? "review.fileMark.one" : "review.fileMark.other", { count });
  };

  return () => unavailable() || mark().count > 0 ? (
    <View
      testID={props.testID}
      class="flex-row shrink-0 items-center"
      accessible
      role={unavailable() ? undefined : "image"}
      accessibilityLabel={label()}
      accessibilityLiveRegion={unavailable() ? "polite" : undefined}
      tooltip={<TooltipContent><Text>{label()}</Text></TooltipContent>}
    >
      {unavailable() ? (
        <Icon name="error-warning" class="size-3.5 text-status-warning" />
      ) : (
        <Each of={mark().avatars} key={([login]) => login}>
          {(entry, index) => (
            <View class={index() < mark().avatars.length - 1 ? "shrink-0 -me-1 rtl:me-0 rtl:-ms-1" : "shrink-0"}>
              <ReviewAvatar person={entry()[1]} />
            </View>
          )}
        </Each>
      )}
    </View>
  ) : null;
}
