import { computed, host, platform, signal, Text, View } from "nsh";
import { Input } from "nsh/base";

import { t } from "../../src/lib/i18n";
import { ConnectionNoticeHost } from "../../src/ui/connection-notice-host";
import {
  connectionNoticeForDraft,
  connectionNoticeHostStates,
  connectionNoticeRtlText,
} from "../../src/ui/connection-notice-host.states";
import type { ConnectionNoticeHostState } from "../../src/ui/connection-notice-host.states";
import { probe } from "../probe";

function NoticeFrame({ state }: { state: ConnectionNoticeHostState }) {
  const { id, width, direction, chatWidth, paddingScale, message, editor } = state;
  const draft = signal("");
  const issue = computed(() => connectionNoticeForDraft(draft()));
  const content = () => {
    switch (message) {
      case "short": return t("connection.unavailable.keepWriting");
      case "long": return t("connection.unavailable.server.remoteDescription");
      case "translated": return connectionNoticeRtlText;
      default: {
        const failure = issue();
        return failure ? t(`connection.unavailable.${failure}.title`) : null;
      }
    }
  };
  return (
    <View testID={`${id}-frame`} style={{ width, direction }}>
      <ConnectionNoticeHost
        testID={id}
        chatWidth={chatWidth}
        paddingScale={paddingScale}
        notice={state.emptyChildren ? [null, false, ""] : content() === null ? null : (
          <Text
            testID={`${id}-${issue() ?? "message"}`}
            class="text-start text-[14px] leading-[20px] text-muted-foreground"
          >
            {content()}
          </Text>
        )}
      />
      {editor ? (
        <Input
          testID={`${id}-editor`}
          role="textbox"
          accessibilityLabel={t("chat.chatInput.placeholder.chatCompact")}
          class="h-8 w-full rounded-none border-0 bg-background p-0 text-[14px] leading-[20px] text-foreground"
          value={draft()}
          onChange={({ value }) => draft.set(value)}
        />
      ) : null}
    </View>
  );
}

export function ConnectionNoticeHostFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {connectionNoticeHostStates.map((state) => <NoticeFrame state={state} />)}
    </View>
  );
}
