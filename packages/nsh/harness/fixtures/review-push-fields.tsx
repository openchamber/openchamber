import { host, platform, signal, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ReviewPushFields } from "../../src/ui/review-push-fields";
import { REVIEW_PUSH_FIELDS_LOCALE, reviewPushFieldsRows } from "../../src/ui/review-push-fields.states";
import { probe } from "../probe";

type State = (typeof reviewPushFieldsRows)[number][number];

function ReviewPushFieldsFrame({ state }: { state: State }) {
  const { id, width, direction = "ltr", props, addChangeId } = state;
  const [topic, hashtags, wip, privateChange] = [
    signal(props.topic), signal(props.hashtags), signal(props.wip), signal(props.privateChange),
  ] as const;
  const track = <T,>(part: string, set: (value: T) => void) => {
    const record = probe(`${id}:${part}`);
    return (value: T) => {
      set(value);
      record();
    };
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ReviewPushFields
        {...props}
        testID={id}
        topic={topic()}
        hashtags={hashtags()}
        wip={wip()}
        privateChange={privateChange()}
        onTopicChange={track("topic", topic.set)}
        onHashtagsChange={track("hashtags", hashtags.set)}
        onWipChange={track("wip", wip.set)}
        onPrivateChange={track("private", privateChange.set)}
        onAddChangeId={addChangeId ? probe(`${id}:add`) : undefined}
      />
    </View>
  );
}

export function ReviewPushFieldsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(REVIEW_PUSH_FIELDS_LOCALE);
  return () => locale() === REVIEW_PUSH_FIELDS_LOCALE ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {reviewPushFieldsRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map((state) => <ReviewPushFieldsFrame state={state} />)}
        </View>
      ))}
    </View>
  ) : null;
}
