import { Scroll, signal, Text, View } from "nsh";
import type { ScrollRef } from "nsh";

import { t } from "../lib/i18n";
import { OverlayScroll } from "./overlay-scrollbar/overlay-scrollbar";

type ErrorResponseDetailsProps = {
  body: string;
  class?: string;
  defaultOpen?: boolean;
  scrollRef?: (scroll: ScrollRef) => void;
  testID?: string;
  thumbTestID?: string;
};

function formatResponseBody(body: string): string {
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}

export function ErrorResponseDetails(props: ErrorResponseDetailsProps) {
  const open = signal(props.defaultOpen ?? false);
  const label = () => t(open() ? "chat.errorDetails.hide" : "chat.errorDetails.show");
  const partID = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;

  return (
    <View testID={props.testID} class={`pt-[0.09375rem] ${props.class ?? ""}`}>
      <View
        testID={partID("trigger")}
        role="button"
        accessibilityLabel={label()}
        accessibilityState={{ expanded: open() }}
        onPress={() => open.set(!open())}
        class="self-start -ms-2 h-6 shrink-0 items-center justify-center rounded-[5px] px-2 whitespace-nowrap text-[12px] leading-[17px] font-medium text-btn-link-fg hover:underline"
      >
        <Text>{label()}</Text>
      </View>
      {open() ? (
        <OverlayScroll
          testID={partID("frame")}
          thumbTestID={props.thumbTestID}
          class="mt-1 w-full max-h-60 overflow-hidden rounded-md bg-muted/30"
          renderTarget={(bindings) => (
            <Scroll
              {...bindings}
              ref={(scroll) => {
                bindings.ref(scroll);
                props.scrollRef?.(scroll);
              }}
              testID={partID("body")}
              class="mr-[6px] min-h-0 max-h-60 shrink"
              contentClass="px-2 py-1"
            >
              <Text class="select-text break-all font-mono text-start text-[12.5px] leading-[18px] text-muted-foreground">
                {formatResponseBody(props.body)}
              </Text>
            </Scroll>
          )}
        />
      ) : null}
    </View>
  );
}
