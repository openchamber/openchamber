import { computed, signal, View, windowSize } from "nsh";
import type { JSX } from "nsh";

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
  const padding = () => {
    const viewport = windowSize().width;
    const inset = viewport >= 1024
      ? Math.max(16, Math.min(24, parentWidth() * 0.03))
      : Math.max(12, Math.min(16, viewport * 0.025));
    return inset * (props.paddingScale ?? 1);
  };
  return () => visible() ? (
    <View class="w-full shrink-0 items-center" onLayout={({ bounds }) => parentWidth.set(bounds.size.width)}>
      <View
        testID={props.testID}
        class="w-full"
        style={{ maxWidth: props.chatWidth === "wider" ? 1024 : 768, paddingHorizontal: padding() }}
      >
        {notice()}
      </View>
    </View>
  ) : null;
}
