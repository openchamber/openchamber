import { computed, signal, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import { inputColumnWidth } from "./chat-column-width";
import { composerColumnPadding } from "./composer-floating-panel";

export type ConnectionNoticeHostProps = {
  notice?: JSX.Element;
  chatWidth?: "default" | "wider";
  paddingScale?: number;
  testID?: string;
};

function hasNotice(content: JSX.Element): boolean {
  if (Array.isArray(content)) return content.some(hasNotice);
  return content != null && content !== false && content !== true && content !== "";
}

export function ConnectionNoticeHost(props: ConnectionNoticeHostProps = {}) {
  const parentWidth = signal(0);
  const notice = computed(() => props.notice);
  const visible = computed(() => hasNotice(notice()));
  const padding = () => composerColumnPadding(windowSize().width, parentWidth()) * (props.paddingScale ?? 1);
  return () => visible() ? (
    <View class="w-full shrink-0 items-center" onLayout={({ bounds }) => parentWidth.set(bounds.size.width)}>
      <View
        testID={props.testID}
        class="w-full"
        style={{ maxWidth: inputColumnWidth(props.chatWidth), paddingHorizontal: padding() }}
      >
        {notice()}
      </View>
    </View>
  ) : null;
}
