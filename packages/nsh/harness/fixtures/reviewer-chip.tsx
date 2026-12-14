import { cleanup, host, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ReviewerPerson, ReviewerState } from "../../src/ui/reviewer-chip";
import { readyReviewerAvatar, reviewerChipStates } from "../../src/ui/reviewer-chip.states";

export function ReviewerPersonFixture() {
  const replaced = signal(false);
  if (host.params.replaceAvatar === "true") {
    const timer = setTimeout(() => replaced.set(true), 1000);
    cleanup(() => clearTimeout(timer));
  }
  void showLocale("ar");
  return () => locale() === "ar" ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground text-[13.5px] leading-[20px] antialiased">
      {reviewerChipStates.map(({ id, width, direction, kind, props }) => (
        <View testID={`${id}-frame`} class="flex-row items-start" style={{ width, direction }}>
          {kind === "person" ? (
            <ReviewerPerson
              testID={id}
              person={id === "reviewer-chip-broken" && replaced() ? { ...props.person, avatarUrl: readyReviewerAvatar } : props.person}
            />
          ) : <ReviewerState testID={id} {...props} />}
        </View>
      ))}
    </View>
  ) : null;
}
